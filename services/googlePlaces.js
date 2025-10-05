// services/googlePlaces.js
const axios = require('axios');

const findBusinesses = async (searchQuery) => {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    const textSearchUrl = `https://maps.googleapis.com/maps/api/place/textsearch/json`;
    const detailsUrl = `https://maps.googleapis.com/maps/api/place/details/json`;
    
    try {
        const searchResponse = await axios.get(textSearchUrl, { params: { query: searchQuery, key: apiKey }});
        if (searchResponse.data.status !== 'OK') {
            console.error('Google Text Search API Error:', searchResponse.data.error_message || searchResponse.data.status);
            return [];
        }
        const places = searchResponse.data.results;

        const detailRequests = places.map(place => {
            return axios.get(detailsUrl, {
                params: {
                    place_id: place.place_id,
                    fields: 'name,formatted_address,rating,reviews,international_phone_number,website,place_id,geometry,opening_hours,user_ratings_total',
                    key: apiKey
                }
            });
        });

        const detailResponses = await Promise.all(detailRequests);

        const initialResults = detailResponses.map(response => {
            const details = response.data.result;
            if (!details || !details.website) return null; // Skip businesses without a website, as we can't verify them

            return {
                name: details.name,
                address: details.formatted_address,
                rating: details.rating || 0,
                reviewCount: details.user_ratings_total || 0,
                googlePlaceId: details.place_id,
                phone: details.international_phone_number,
                website: details.website,
                reviews: details.reviews || [],
                location: {
                    type: 'Point',
                    coordinates: [details.geometry.location.lng, details.geometry.location.lat]
                },
                opening_hours: {
                    open_now: details.opening_hours ? details.opening_hours.open_now : false
                }
            };
        }).filter(Boolean); // Remove null results

        return initialResults;

    } catch (error) {
        console.error('Error fetching data from Google Places:', error.message);
        return [];
    }
};

module.exports = { findBusinesses };