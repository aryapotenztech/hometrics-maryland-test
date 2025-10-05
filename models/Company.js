// models/Company.js
const mongoose = require('mongoose');

// Sub-schemas remain the same
const reviewSchema = new mongoose.Schema({
    author_name: String, rating: Number, text: String, relative_time_description: String
});
const pointSchema = new mongoose.Schema({
    type: { type: String, enum: ['Point'], required: true },
    coordinates: { type: [Number], required: true } // [longitude, latitude]
});

const companySchema = new mongoose.Schema({
    name: { type: String, required: true },
    address: { type: String },
    phone: { type: String },
    website: { type: String },
    rating: { type: Number, index: true },
    reviewCount: { type: Number, default: 0, index: true },
    reviews: [reviewSchema],
    googlePlaceId: { type: String, required: true, unique: true, index: true },

    // --- NEW: Fields for verified professional data ---
    category: { type: String, index: true }, // e.g., "Legal", "Mortgage"
    services: [{ type: String, index: true }], // Verified services from the company's website
    differentiators: [{ type: String, index: true }], // Verified differentiators
    badges: [String], // Badges assigned based on data (e.g., "Top Rated")
    verifiedAt: { type: Date, default: null }, // When services/differentiators were verified

    // --- Existing fields ---
    location: { type: pointSchema, index: '2dsphere' },
    opening_hours: { open_now: Boolean },
    isClaimed: { type: Boolean, default: false },
    ownerEmail: { type: String, default: null }
}, { timestamps: true });

const Company = mongoose.model('Company', companySchema);
module.exports = Company;
