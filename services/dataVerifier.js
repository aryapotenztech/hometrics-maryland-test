// services/dataVerifier.js
const axios = require('axios');

const verifyKeywordsOnSite = async (website, keywords) => {
    if (!website || !keywords || keywords.length === 0) {
        return [];
    }

    // defensive parse
    let domain;
    try {
        domain = new URL(website).hostname.replace('www.', '');
    } catch (err) {
        console.warn('Invalid website URL for verification:', website);
        return [];
    }

    const apiKey = process.env.CUSTOM_SEARCH_API_KEY;
    const searchEngineId = process.env.SEARCH_ENGINE_ID;
    const searchUrl = 'https://www.googleapis.com/customsearch/v1';

    // If API key or search engine id aren't configured, don't attempt verification
    if (!apiKey || !searchEngineId) {
        console.warn('Custom search API key or engine ID not configured; skipping verification.');
        return [];
    }

    const verifiedKeywords = [];

    // Create a batch of search queries to run in parallel (but limit concurrency if needed)
    const searchPromises = keywords.map(keyword => {
        return axios.get(searchUrl, {
            params: {
                key: apiKey,
                cx: searchEngineId,
                q: `site:${domain} "${keyword}"`
            },
            timeout: 8000
        });
    });

    try {
        const searchHttpResponses = await Promise.allSettled(searchPromises);

        searchHttpResponses.forEach((result, index) => {
            if (result.status === 'fulfilled' && result.value && result.value.data && result.value.data.searchInformation) {
                const total = parseInt(result.value.data.searchInformation.totalResults || '0', 10);
                if (total > 0) verifiedKeywords.push(keywords[index].trim());
            }
        });
    } catch (error) {
        console.error(`Error during keyword verification for ${domain}:`, error.message);
    }

    console.log(`Verified ${verifiedKeywords.length} keywords for ${domain}: [${verifiedKeywords.join(', ')}]`);
    return verifiedKeywords;
};

module.exports = {
    verifyKeywordsOnSite
};
