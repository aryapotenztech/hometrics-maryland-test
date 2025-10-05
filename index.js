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

// In-memory store for background verification tasks. In production, use Redis or a similar job queue.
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
        
        // Prepare data for the frontend and start background verification
        const frontendResults = initialResults.map(biz => ({ ...biz, needsVerification: true }));
        verificationQueue.set(searchId, [...initialResults]); // Clone data for the queue
        
        // Start the background process without waiting for it to finish
        startBackgroundEnrichment(searchId, category);

        res.json({ initialResults: frontendResults, searchId });

    } catch (error) {
        console.error('Initial Search error:', error);
        res.status(500).json({ message: 'Server error during initial search.' });
    }
});

// NEW ENDPOINT for filtering existing data in the DB
app.get('/api/filter', async (req, res) => {
    const { category, location, sortBy, services, differentiators, minRating, openNow, userLat, userLon } = req.query;

    try {
        let mongoFilter = {
            category: category,
            address: { $regex: location, $options: 'i' }
        };

        if (services) mongoFilter.services = { $all: services.split(',') };
        if (differentiators) mongoFilter.differentiators = { $all: differentiators.split(',') };
        if (minRating) mongoFilter.rating = { $gte: parseFloat(minRating) };
        if (openNow === 'true') mongoFilter['opening_hours.open_now'] = true;

        let mongoSort = {};
        if (sortBy === 'rating') mongoSort.rating = -1;
        if (sortBy === 'reviews') mongoSort.reviewCount = -1;
        
        const companies = await Company.find(mongoFilter).sort(mongoSort).limit(50);
        res.json(companies);
    } catch(error) {
        console.error("Filter error:", error);
        res.status(500).json({ message: 'Failed to filter results' });
    }
});

// NEW ENDPOINT for the frontend to poll for live updates
app.get('/api/poll-updates', async (req, res) => {
    const { searchId } = req.query;
    const companyToUpdate = verificationQueue.get(searchId)?.shift(); // Get and remove the next company

    if (companyToUpdate) {
        // Find the latest version of this company from the database
        const enrichedCompany = await Company.findOne({ googlePlaceId: companyToUpdate.googlePlaceId });
        res.status(200).json({ updatedCompany: enrichedCompany });
    } else {
        // No more companies in the queue for this searchId
        verificationQueue.delete(searchId);
        res.status(204).send(); // No Content
    }
});

// STAGE 2: BACKGROUND ENRICHMENT FUNCTION
const startBackgroundEnrichment = async (searchId, category) => {
    const companiesToVerify = verificationQueue.get(searchId) || [];
    console.log(`Starting background enrichment for searchId ${searchId} with ${companiesToVerify.length} companies.`);

    for (const business of companiesToVerify) {
        const categoryData = professionalData[category];
        if (!categoryData) continue;

        const keywordsToVerify = [...categoryData.services, ...categoryData.differentiators];
        const verifiedKeywords = await verifyKeywordsOnSite(business.website, keywordsToVerify);
        
        business.category = category;
        business.services = verifiedKeywords.filter(kw => categoryData.services.includes(kw));
        business.differentiators = verifiedKeywords.filter(kw => categoryData.differentiators.includes(kw));
        
        assignBadges(business);

        // Save the single enriched company to the database
        await Company.updateOne({ googlePlaceId: business.googlePlaceId }, { $set: business }, { upsert: true });
        console.log(`Enriched and saved: ${business.name}`);
    }
    console.log(`Finished enrichment for searchId ${searchId}.`);
};

// --- Other files like models and services do not need changes from the last correct version ---

app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});