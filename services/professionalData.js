// services/professionalData.js

const professionalData = {
    "Title": {
        services: ["1031 Exchange", "Builder/Developer Services", "Commercial Purchase", "Commercial Refinance", "Deed Preparation & Transfer", "Document Recording", "Escrow & Settlement Services", "Investor Transactions", "Lender’s Policy", "New Construction", "Owner’s Policy", "Portfolio / Bulk Transactions", "Power of Attorney", "Residential Purchase", "Residential Refinance", "Title Insurance", "Title Search & Examination"],
        differentiators: ["Attorney-Owned", "Free Quote", "International Closings", "Investor-Friendly", "Multilingual Staff", "Remote Online Notarization (RON)", "Same-Day Closings", "Wire Fraud Protection"]
    },
    "Mortgage": {
        services: ["Bridge Loans", "Cash-Out Refinance", "Conventional Loans", "Down Payment Assistance Guidance", "FHA Loans", "First-Time Homebuyer Programs", "Float-Down Option", "HELOC", "Home Affordability Planning", "Home Equity Loan", "Jumbo Loans", "Condo / Co-op", "Investment Property", "Multi-Family (2–4 Units)", "New Construction", "Portfolio (5+ Units)", "Primary Residence", "Renovation", "Second Home", "Commercial", "USDA Loans", "VA Loans"],
        differentiators: ["Equal Housing Lender", "First-Time Buyer Specialists", "In-House Underwriting", "Investor-Friendly (DSCR)", "Lender-Paid Appraisal (Promo)", "Local Market Expertise", "Multilingual Staff", "Rate Match Guarantee", "Renovation Experts", "Same-Day Pre-Approval", "Self-Employed Specialists", "Weekend Availability"]
    },
    "Legal": {
        services: ["Business Formation", "Elder Planning", "Estate Planning", "Guardianship", "Land Use & Zoning", "Landlord/Tenant Disputes", "Lease Agreements", "Probate & Estate Administration", "Real Estate Contract Review", "Trust & Estate Administration", "Entity Setup & Structuring", "Inheritance/Title Transfer", "Power of Attorney", "Family Property Disputes"],
        differentiators: ["Board-Certified Specialist", "Document Automation / Online Intake", "Flat Fee Services Available", "Free Initial Consultation", "Hourly / Retainer Options", "Multi-State Licensed", "Real Estate Law Specialists", "Transparent Timelines", "Virtual Consultations", "Weekend / Evening Availability"]
    },
    "Accounting": {
        services: ["1031 Exchange Support", "Annual Real Estate Tax Filing", "Bookkeeping for Property Owners", "Bookkeeping for Realtors / Real Estate Agents", "Capital Gains Strategy", "Depreciation & Cost Segregation", "Investor Portfolio Analysis", "LLC / Entity Setup Advice", "Multi-State Tax Support", "Partnership & Trust Tax Filing", "Real Estate Business Accounting", "Real Estate Tax Planning", "Rental Income Reporting", "Short-Term Rental Accounting", "Trust / Estate Return", "Audit / IRS Representation", "Payroll", "Tax Strategy + Advisory"],
        differentiators: ["CPA / EA Certified", "Dedicated Real Estate Bookkeeper", "Fixed-Fee Packages Available", "Real Estate Specialization", "Same-Day Response Guarantee", "Virtual Services Available"]
    },
    "Property Management": {
        services: ["Tenant Screening & Placement", "Rent Collection", "Payment Processing", "Maintenance Coordination", "Property Inspections", "Lease Enforcement & Legal Compliance", "Accounting & Financial Reporting", "Vacancy Marketing", "Owner Communication", "HOA/Condo Management"],
        differentiators: ["24/7 Emergency Maintenance", "Online Owner Portal", "Eviction Guarantee", "Certified Property Manager", "In-House Maintenance Team"]
    },
    "Insurance": {
        services: ["Builder’s Risk Insurance", "Commercial Property Insurance", "Condo Insurance", "Earthquake Insurance", "Flood Insurance", "Homeowners Insurance", "Landlord / Rental Property Insurance", "Loss of Rents Coverage", "Mobile / Manufactured Home Insurance", "Multi-Family Property Insurance", "Real Estate Investor Insurance", "Short-Term Rental (Airbnb/VRBO) Insurance", "Umbrella Liability Coverage", "Vacant Land Insurance"],
        differentiators: ["24/7 Service Line", "Annual Remarketing Service", "Claims Advocacy Support", "Coastal / Wind Specialist", "High-Value Home Expertise", "Independent Broker (Multi-Carrier)", "Investor / Portfolio Programs", "Lender / Closing Coordination", "Same-Day Bind", "Same-Day Quote"]
    }
};

const assignBadges = (company) => {
    company.badges = [];
    if (company.rating >= 4.8 && company.reviewCount > 50) {
        company.badges.push("Top Rated");
    }
    if (company.reviewCount > 200) {
        company.badges.push("Local Legend");
    }
    // "Trending" could be based on recent activity, for now it's random
    if (Math.random() > 0.8) { 
        company.badges.push("Trending");
    }
    return company;
};

module.exports = {
    professionalData,
    assignBadges
};