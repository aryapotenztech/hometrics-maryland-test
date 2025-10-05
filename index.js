// index.js
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const { findBusinesses } = require('./services/googlePlaces');
const { professionalData, assignBadges } = require('./services/professionalData');
const { verifyKeywordsOnSite } = require('./services/dataVerifier');
const Company = require('./models/Company');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.json());
app.use(express.static('public'));

mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('✅ MongoDB connected successfully.'))
    .catch(err => console.error('❌ MongoDB connection error:', err));

const verificationQueue = new Map();

app.get('/api/filters', (req, res) => {
    res.json(professionalData);
});

// STAGE 1: INSTANT SEARCH
app.get('/api/search', async (req, res) => {
    const { category, location } = req.query;
    if (!category || !location) {
        return res.status(400).json({ message: 'Category and location are required.' });
    }
    const fullQuery = `${category.toLowerCase().trim()} in ${location.toLowerCase().trim()}`;

    try {
        const initialResults = await findBusinesses(fullQuery);
        const searchId = uuidv4();

        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const toVerify = [];
        
        // First, upsert all basic data
        const bulkOps = initialResults.map(place => ({
            updateOne: {
                filter: { googlePlaceId: place.googlePlaceId },
                update: {
                    $set: {
                        name: place.name,
                        address: place.address,
                        phone: place.phone,
                        website: place.website,
                        rating: place.rating || 0,
                        reviewCount: place.reviewCount || 0,
                        location: place.location,
                        opening_hours: place.opening_hours || { open_now: false },
                        googlePlaceId: place.googlePlaceId
                    }
                },
                upsert: true
            }
        }));
        if (bulkOps.length > 0) await Company.bulkWrite(bulkOps);

        // Now fetch from DB and determine what needs verification
        const frontendResults = [];
        for (const biz of initialResults) {
            const existing = await Company.findOne({ googlePlaceId: biz.googlePlaceId }).lean();
            
            let needsVerification = false;
            if (!existing.verifiedAt || 
                new Date(existing.verifiedAt) < sevenDaysAgo || 
                existing.category !== category) {
                toVerify.push(biz);
                needsVerification = true;
            }
            
            frontendResults.push({
                ...existing,
                needsVerification
            });
        }

        if (toVerify.length > 0) {
            verificationQueue.set(searchId, toVerify);
            startBackgroundEnrichment(searchId, category).catch(err => console.error('Background enrichment error:', err));
        } else {
            verificationQueue.set(searchId, []);
        }

        res.json({ initialResults: frontendResults, searchId });

    } catch (error) {
        console.error('Initial Search error:', error);
        res.status(500).json({ message: 'Server error during initial search.' });
    }
});

// FILTER ENDPOINT - Only filters already verified data
app.get('/api/filter', async (req, res) => {
    const { 
        category, 
        location, 
        sortBy, 
        services, 
        differentiators, 
        minRating, 
        maxRating,
        minReviews,
        openNow, 
        userLat, 
        userLon, 
        limit = 100, 
        skip = 0 
    } = req.query;

    try {
        let mongoFilter = {};
        
        // IMPORTANT: Only show verified companies when filtering
        mongoFilter.verifiedAt = { $exists: true, $ne: null };
        
        // Category filter
        if (category) mongoFilter.category = category;
        
        // Location filter
        if (location) mongoFilter.address = { $regex: location, $options: 'i' };

        // Services filter - ANY match
        if (services) {
            const svcArr = services.split(',').map(s => s.trim()).filter(Boolean);
            if (svcArr.length > 0) {
                mongoFilter.services = { $in: svcArr };
            }
        }
        
        // Differentiators filter - ANY match
        if (differentiators) {
            const diffArr = differentiators.split(',').map(s => s.trim()).filter(Boolean);
            if (diffArr.length > 0) {
                mongoFilter.differentiators = { $in: diffArr };
            }
        }

        // Rating filters
        if (minRating) {
            const minRatingNum = parseFloat(minRating);
            if (minRatingNum > 0) {
                mongoFilter.rating = { $gte: minRatingNum };
            }
        }
        if (maxRating) {
            if (!mongoFilter.rating) mongoFilter.rating = {};
            mongoFilter.rating.$lte = parseFloat(maxRating);
        }

        // Review count filter
        if (minReviews) {
            const minReviewsNum = parseInt(minReviews);
            if (minReviewsNum > 0) {
                mongoFilter.reviewCount = { $gte: minReviewsNum };
            }
        }

        // Open now filter
        if (openNow === 'true') {
            mongoFilter['opening_hours.open_now'] = true;
        }

        console.log('Filter query:', JSON.stringify(mongoFilter, null, 2));

        // Sorting
        let mongoSort = {};
        if (sortBy === 'rating') mongoSort = { rating: -1, reviewCount: -1 };
        else if (sortBy === 'reviews') mongoSort = { reviewCount: -1, rating: -1 };
        else if (sortBy === 'name') mongoSort = { name: 1 };

        // Distance sorting with geospatial query
        if (sortBy === 'distance' && userLat && userLon) {
            const lat = parseFloat(userLat), lon = parseFloat(userLon);
            const agg = [
                {
                    $geoNear: {
                        near: { type: "Point", coordinates: [lon, lat] },
                        distanceField: "distance",
                        spherical: true,
                        query: mongoFilter,
                        maxDistance: 100000
                    }
                },
                { $skip: parseInt(skip) },
                { $limit: parseInt(limit) }
            ];
            const companies = await Company.aggregate(agg);
            console.log(`Geo query returned ${companies.length} companies`);
            return res.json(companies);
        }

        // Normal query
        const companies = await Company.find(mongoFilter)
            .sort(mongoSort)
            .skip(parseInt(skip))
            .limit(parseInt(limit))
            .lean();
        
        console.log(`Filter returned ${companies.length} companies`);
        res.json(companies);
    } catch(error) {
        console.error("Filter error:", error);
        res.status(500).json({ message: 'Failed to filter results', error: error.message });
    }
});

// POLL ENDPOINT
app.get('/api/poll-updates', async (req, res) => {
    const { searchId } = req.query;
    if (!searchId) return res.status(400).json({ message: 'searchId required' });

    const queue = verificationQueue.get(searchId);
    if (!queue) return res.status(204).send();

    const next = queue.shift();
    if (next) {
        const enrichedCompany = await Company.findOne({ googlePlaceId: next.googlePlaceId }).lean();
        verificationQueue.set(searchId, queue);
        return res.status(200).json({ updatedCompany: enrichedCompany });
    } else {
        verificationQueue.delete(searchId);
        return res.status(204).send();
    }
});

// BACKGROUND ENRICHMENT
const startBackgroundEnrichment = async (searchId, category) => {
    const companiesToVerify = verificationQueue.get(searchId) || [];
    console.log(`Starting background enrichment for searchId ${searchId} with ${companiesToVerify.length} companies.`);

    for (const business of companiesToVerify) {
        try {
            const existing = await Company.findOne({ googlePlaceId: business.googlePlaceId }).lean();

            const categoryData = professionalData[category] || { services: [], differentiators: [] };
            const keywordsToVerify = [...categoryData.services, ...categoryData.differentiators];

            const verifiedKeywords = await verifyKeywordsOnSite(business.website, keywordsToVerify);

            const normalized = verifiedKeywords.map(k => k.trim());
            const servicesVerified = normalized.filter(kw => categoryData.services.includes(kw));
            const diffsVerified = normalized.filter(kw => categoryData.differentiators.includes(kw));

            // Assign badges
            const mergedForBadges = {
                ...business,
                rating: business.rating || (existing && existing.rating) || 0,
                reviewCount: business.reviewCount || (existing && existing.reviewCount) || 0
            };
            const withBadges = assignBadges(mergedForBadges);

            const enriched = {
                name: business.name,
                address: business.address,
                phone: business.phone,
                website: business.website,
                rating: business.rating || 0,
                reviewCount: business.reviewCount || 0,
                location: business.location,
                opening_hours: business.opening_hours || { open_now: false },
                googlePlaceId: business.googlePlaceId,
                category,
                services: servicesVerified,
                differentiators: diffsVerified,
                badges: withBadges.badges || [],
                verifiedAt: new Date()
            };

            await Company.updateOne(
                { googlePlaceId: business.googlePlaceId },
                { $set: enriched },
                { upsert: true }
            );

            console.log(`✅ Enriched ${business.name}: ${servicesVerified.length} services, ${diffsVerified.length} differentiators, ${withBadges.badges.length} badges`);
        } catch (err) {
            console.error(`❌ Error enriching ${business.name}:`, err.message || err);
        }
    }

    verificationQueue.set(searchId, []);
    console.log(`Finished enrichment for searchId ${searchId}.`);
};

app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});