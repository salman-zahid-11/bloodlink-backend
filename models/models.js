const mongoose = require("mongoose");
const jsonDb = require("../config/jsonDb");

// Define Schemas for Mongoose
const UserSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  studentId: { type: String, required: true },
  department: { type: String, required: true },
  session: { type: String, required: true },
  bloodGroup: { type: String, required: true },
  gender: { type: String, required: true },
  phone: { type: String, required: true },
  address: { type: String, default: "" }, // Added address field
  role: { type: String, enum: ["Donor", "Recipient", "Admin"], default: "Donor" },
  profileImage: { type: String, default: "" },
  availabilityStatus: { type: String, enum: ["Available", "Busy", "Temporarily unavailable"], default: "Available" },
  lastDonationDate: { type: Date },
  totalDonations: { type: Number, default: 0 },
  eligibleAfter: { type: Date },
  medicalNotes: { type: String, default: "" }
}, { timestamps: true });

const DonationSchema = new mongoose.Schema({
  donorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  donationDate: { type: Date, required: true },
  verificationStatus: { type: String, enum: ["Pending", "Approved", "Rejected"], default: "Pending" },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  notes: { type: String, default: "" }
}, { timestamps: true });

const RequestSchema = new mongoose.Schema({
  requesterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  bloodGroup: { type: String, required: true },
  hospital: { type: String, required: true },
  location: { type: String, required: true },
  urgency: { type: String, enum: ["Low", "Medium", "High", "Critical"], default: "Medium" },
  contactPhone: { type: String, required: true },
  notes: { type: String, default: "" },
  status: { type: String, enum: ["Active", "Fulfilled"], default: "Active" }
}, { timestamps: true });

const NotificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  type: { type: String, enum: ["SOS", "Eligibility", "Announcement", "Milestone"], default: "SOS" },
  read: { type: Boolean, default: false }
}, { timestamps: true });

const AchievementSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  badgeName: { type: String, required: true },
  icon: { type: String, required: true },
  description: { type: String, required: true },
  earnedAt: { type: Date, default: Date.now }
}, { timestamps: true });

// Compile Mongoose models
const MongoUser = mongoose.model("User", UserSchema);
const MongoDonation = mongoose.model("Donation", DonationSchema);
const MongoRequest = mongoose.model("Request", RequestSchema);
const MongoNotification = mongoose.model("Notification", NotificationSchema);
const MongoAchievement = mongoose.model("Achievement", AchievementSchema);

// Factory function to create model proxies
function createModelProxy(mongoModel, jsonModel) {
  return new Proxy(function DummyConstructor() {}, {
    get(target, prop) {
      const activeDb = global.useJsonDb ? jsonModel : mongoModel;
      let val = Reflect.get(activeDb, prop);
      if (typeof val === "function") {
        return val.bind(activeDb);
      }
      return val;
    },
    set(target, prop, value) {
      const activeDb = global.useJsonDb ? jsonModel : mongoModel;
      return Reflect.set(activeDb, prop, value);
    },
    construct(target, args) {
      const activeDb = global.useJsonDb ? jsonModel : mongoModel;
      return Reflect.construct(activeDb, args);
    }
  });
}

const UserProxy = createModelProxy(MongoUser, jsonDb.User);
const DonationProxy = createModelProxy(MongoDonation, jsonDb.Donation);
const RequestProxy = createModelProxy(MongoRequest, jsonDb.Request);
const NotificationProxy = createModelProxy(MongoNotification, jsonDb.Notification);
const AchievementProxy = createModelProxy(MongoAchievement, jsonDb.Achievement);

module.exports = {
  User: UserProxy,
  Donation: DonationProxy,
  Request: RequestProxy,
  Notification: NotificationProxy,
  Achievement: AchievementProxy
};
