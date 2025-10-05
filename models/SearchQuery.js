// models/SearchQuery.js
const mongoose = require('mongoose');

const searchQuerySchema = new mongoose.Schema({
    query: {
        type: String,
        required: true,
        unique: true,
        index: true
    }
}, { timestamps: true }); // `updatedAt` tells us the last time this query was synced with Google

const SearchQuery = mongoose.model('SearchQuery', searchQuerySchema);

module.exports = SearchQuery;