// services/dataVerifier.js
const axios = require('axios');

const verifyKeywordsOnSite = async (website, keywords) => {
    if (!website || !keywords || keywords.length === 0) {
        return [];
    }
    
    const apiKey = process.env.CUSTOM_SEARCH_API_KEY;
    const searchEngineId = process.env.SEARCH_ENGINE_ID;
    const searchUrl = 'https://www.googleapis.com/customsearch/v1';

    // Sanitize the website URL to get a clean domain for the search query
    const domain = new URL(website).hostname.replace('www.', '');
    const verifiedKeywords = [];

    // Create a batch of search queries to run in parallel
    const searchPromises = keywords.map(keyword => {
        return axios.get(searchUrl, {
            params: {
                key: apiKey,
                cx: searchEngineId,
                q: `site:${domain} "${keyword}"` // Target the search to the specific website
            }
        });
    });

    try {
        const searchHttpResponses = await Promise.allSettled(searchPromises);

        searchHttpResponses.forEach((result, index) => {
            // Check if the promise was fulfilled and the search returned any items
            if (result.status === 'fulfilled' && result.value.data.searchInformation.totalResults !== '0') {
                verifiedKeywords.push(keywords[index]);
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