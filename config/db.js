const mongoose = require("mongoose");

global.useJsonDb = false;

async function connectDB() {
  const mongoURI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/bloodlink";
  try {
    mongoose.set("strictQuery", false);
    // Connect to MongoDB with a 2-second timeout so it fails fast if not running
    await mongoose.connect(mongoURI, {
      serverSelectionTimeoutMS: 2000
    });
    console.log("[DATABASE] MongoDB connected successfully.");
    global.useJsonDb = false;
  } catch (err) {
    console.warn("[DATABASE] MongoDB connection failed:", err.message);
    console.warn("[DATABASE] Falling back to Local JSON database (backend/data/db.json).");
    global.useJsonDb = true;
  }
}

module.exports = connectDB;
