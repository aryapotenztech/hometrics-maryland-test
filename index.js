// index.js
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid'); // To create unique search IDs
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

// In-memory store for background verification tasks. In production, use Redis or a proper job queue.
const verificationQueue = new Map(); // { searchId: [companyObj, ...] }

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

        // Determine which businesses need verification by checking DB and verifiedAt timestamp (7 days)
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const toVerify = [];
        for (const biz of initialResults) {
            // Try to find existing company
            const existing = await Company.findOne({ googlePlaceId: biz.googlePlaceId }).lean();
            if (!existing) {
                // Not in DB — add to verify queue and also persist basic details so polling can return saved records
                toVerify.push(biz);
            } else {
                // If verifiedAt exists and is recent and category matches, skip verifying
                const isVerifiedRecent = existing.verifiedAt && new Date(existing.verifiedAt) >= sevenDaysAgo;
                const categoryMatches = (!existing.category && !category) || (existing.category === category);
                if (!isVerifiedRecent || !categoryMatches) {
                    // We want to re-verify only if it's stale OR the category was changed (but let's avoid re-verifying if only category changed and verifiedAt is recent)
                    // Reasoning: user may change category intentionally — we will re-run verification only if verifiedAt is stale
                    toVerify.push(biz);
                } else {
                    // DB record is recent and verified; ensure front-end sees latest DB state
                    // We will not add to verify queue
                }
            }
        }

        // Save initial results placeholders to DB (upsert) so poll endpoint can return enriched results as they are saved.
        const bulkOps = initialResults.map(place => ({
            updateOne: {
                filter: { googlePlaceId: place.googlePlaceId },
                update: {
                    $setOnInsert: {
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

        // Prepare data for the frontend and start background verification only for needed companies
        const frontendResults = initialResults.map(biz => {
            // If DB has a recent verified record, return that version for the client (so user sees verified results immediately)
            return {
                ...biz,
                needsVerification: toVerify.some(t => t.googlePlaceId === biz.googlePlaceId)
            };
        });

        if (toVerify.length > 0) {
            verificationQueue.set(searchId, toVerify);
            // Start the background process (non-blocking)
            startBackgroundEnrichment(searchId, category).catch(err => console.error('Background enrichment error:', err));
        } else {
            // queue is empty: set an empty array so polling returns 204 quickly
            verificationQueue.set(searchId, []);
        }

        res.json({ initialResults: frontendResults, searchId });

    } catch (error) {
        console.error('Initial Search error:', error);
        res.status(500).json({ message: 'Server error during initial search.' });
    }
});

// NEW ENDPOINT for filtering existing data in the DB
app.get('/api/filter', async (req, res) => {
    const { category, location, sortBy, services, differentiators, minRating, openNow, userLat, userLon, limit = 50, skip = 0 } = req.query;

    try {
        // Base filter: category + address contains location
        let mongoFilter = {};
        if (category) mongoFilter.category = category;
        if (location) mongoFilter.address = { $regex: location, $options: 'i' };

        // If services/differentiators provided, split and normalize
        if (services) {
            const svcArr = services.split(',').map(s => s.trim()).filter(Boolean);
            if (svcArr.length > 0) mongoFilter.services = { $all: svcArr };
        }
        if (differentiators) {
            const diffArr = differentiators.split(',').map(s => s.trim()).filter(Boolean);
            if (diffArr.length > 0) mongoFilter.differentiators = { $all: diffArr };
        }
        if (minRating) mongoFilter.rating = { $gte: parseFloat(minRating) };
        if (openNow === 'true') mongoFilter['opening_hours.open_now'] = true;

        // Sorting
        let mongoSort = {};
        if (sortBy === 'rating') mongoSort.rating = -1;
        else if (sortBy === 'reviews') mongoSort.reviewCount = -1;

        // Distance sorting (if coordinates passed)
        if (sortBy === 'distance' && userLat && userLon) {
            const lat = parseFloat(userLat), lon = parseFloat(userLon);
            // Use aggregation with $geoNear for accurate distance sorting
            const agg = [
                {
                    $geoNear: {
                        near: { type: "Point", coordinates: [lon, lat] },
                        distanceField: "distanceMeters",
                        spherical: true,
                        query: mongoFilter,
                        limit: parseInt(limit)
                    }
                },
                { $skip: parseInt(skip) }
            ];
            if (mongoSort && Object.keys(mongoSort).length) {
                agg.push({ $sort: mongoSort });
            }
            const companies = await Company.aggregate(agg);
            return res.json(companies);
        }

        // Normal query (no geo)
        const companies = await Company.find(mongoFilter).sort(mongoSort).skip(parseInt(skip)).limit(parseInt(limit)).lean();
        res.json(companies);
    } catch(error) {
        console.error("Filter error:", error);
        res.status(500).json({ message: 'Failed to filter results' });
    }
});

// NEW ENDPOINT for the frontend to poll for live updates
app.get('/api/poll-updates', async (req, res) => {
    const { searchId } = req.query;
    if (!searchId) return res.status(400).json({ message: 'searchId required' });

    const queue = verificationQueue.get(searchId);
    if (!queue) return res.status(204).send(); // No queue -> no updates

    // Pop the next company and return the latest DB version
    const next = queue.shift();
    if (next) {
        // Get latest version from DB
        const enrichedCompany = await Company.findOne({ googlePlaceId: next.googlePlaceId }).lean();
        // Put updated queue back (it was mutated)
        verificationQueue.set(searchId, queue);
        return res.status(200).json({ updatedCompany: enrichedCompany });
    } else {
        // Finished
        verificationQueue.delete(searchId);
        return res.status(204).send();
    }
});

// STAGE 2: BACKGROUND ENRICHMENT FUNCTION
const startBackgroundEnrichment = async (searchId, category) => {
    const companiesToVerify = verificationQueue.get(searchId) || [];
    console.log(`Starting background enrichment for searchId ${searchId} with ${companiesToVerify.length} companies.`);

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    for (const business of companiesToVerify) {
        try {
            // Load existing DB company
            const existing = await Company.findOne({ googlePlaceId: business.googlePlaceId }).lean();

            // Skip if already verified recently
            if (existing && existing.verifiedAt && new Date(existing.verifiedAt) >= sevenDaysAgo) {
                console.log(`Skipping ${business.name} — recently verified (${existing.verifiedAt})`);
                continue;
            }

            const categoryData = professionalData[category] || { services: [], differentiators: [] };
            const keywordsToVerify = [...categoryData.services, ...categoryData.differentiators];

            const verifiedKeywords = await verifyKeywordsOnSite(business.website, keywordsToVerify);

            // Normalize and split into services vs differentiators
            const normalized = verifiedKeywords.map(k => k.trim());
            const servicesVerified = normalized.filter(kw => categoryData.services.includes(kw));
            const diffsVerified = normalized.filter(kw => categoryData.differentiators.includes(kw));

            // Attach category, normalized arrays, badges, verifiedAt
            const enriched = {
                category,
                services: servicesVerified,
                differentiators: diffsVerified,
                verifiedAt: new Date()
            };

            // Add badges based on business metrics (uses current info from business or DB)
            const mergedForBadges = {
                ...business,
                rating: business.rating || (existing && existing.rating) || 0,
                reviewCount: business.reviewCount || (existing && existing.reviewCount) || 0
            };
            const withBadges = assignBadges(mergedForBadges);
            enriched.badges = withBadges.badges || [];

            // Persist to DB (upsert)
            await Company.updateOne(
                { googlePlaceId: business.googlePlaceId },
                { $set: { ...business, ...enriched } },
                { upsert: true }
            );

            console.log(`Enriched and saved: ${business.name}`);
        } catch (err) {
            console.error(`Error enriching ${business.name}:`, err.message || err);
        }
    }

    // After finishing, ensure the queue for this searchId is set to empty so poll returns 204
    verificationQueue.set(searchId, []);
    console.log(`Finished enrichment for searchId ${searchId}.`);
};

// --- Other files like models and services remain the same ---
app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});
