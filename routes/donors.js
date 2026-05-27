const express = require("express");
const router = express.Router();
const { User, Donation, Achievement, Notification } = require("../models/models");
const { authMiddleware } = require("../middleware/authMiddleware");

// Helper to check and assign badges
async function checkAndAssignBadges(user, io) {
  const achievements = [];
  const total = user.totalDonations || 0;

  // Badge list definitions
  const badgeRules = [
    { limit: 1, name: "First Donation", icon: "award", desc: "Successfully saved a life for the first time!" },
    { limit: 3, name: "Lifesaver", icon: "shield", desc: "Completed 3 blood donations on campus!" },
    { limit: 5, name: "Emergency Hero", icon: "heart", desc: "Completed 5+ blood donations! A true campus hero." },
    { limit: 10, name: "Golden Donor", icon: "zap", desc: "Completed 10+ blood donations. Legendary status!" }
  ];

  for (const rule of badgeRules) {
    if (total >= rule.limit) {
      const exists = await Achievement.findOne({ userId: user._id, badgeName: rule.name });
      if (!exists) {
        const newBadge = await Achievement.create({
          userId: user._id,
          badgeName: rule.name,
          icon: rule.icon,
          description: rule.desc,
          earnedAt: new Date()
        });
        achievements.push(newBadge);

        // Add Notification
        await Notification.create({
          userId: user._id,
          title: `New Badge Unlocked: ${rule.name}!`,
          message: `Congratulations! You have earned the "${rule.name}" badge for your ${total} donations.`,
          type: "Milestone"
        });

        // Notify client via socket if online
        if (io) {
          io.to(user._id.toString()).emit("notification", {
            title: `New Badge Unlocked: ${rule.name}!`,
            message: rule.desc,
            type: "Milestone"
          });
        }
      }
    }
  }
  return achievements;
}

// @route   GET /api/donors/search
// @desc    Search and filter donors
router.get("/search", async (req, res) => {
  try {
    const { bloodGroup, department, location, availability, eligibility } = req.query;
    const filter = { role: "Donor" };

    if (bloodGroup) {
      filter.bloodGroup = bloodGroup;
    }
    if (department) {
      filter.department = department;
    }
    if (availability) {
      filter.availabilityStatus = availability;
    }

    let donors = await User.find(filter);

    // If searching by location, filter matches by address/notes or standard matching
    if (location) {
      const normalizedQuery = location.toLowerCase();
      donors = donors.filter(d => 
        (d.address && d.address.toLowerCase().includes(normalizedQuery)) ||
        (d.department && d.department.toLowerCase().includes(normalizedQuery))
      );
    }

    // Filter by eligibility if requested
    const today = new Date();
    if (eligibility === "eligible") {
      donors = donors.filter(d => !d.eligibleAfter || new Date(d.eligibleAfter) <= today);
    } else if (eligibility === "ineligible") {
      donors = donors.filter(d => d.eligibleAfter && new Date(d.eligibleAfter) > today);
    }

    // Map output to exclude sensitive details like password
    const result = donors.map(d => ({
      id: d._id,
      name: d.name,
      email: d.email,
      studentId: d.studentId,
      department: d.department,
      session: d.session,
      bloodGroup: d.bloodGroup,
      gender: d.gender,
      phone: d.phone,
      address: d.address || "",
      availabilityStatus: d.availabilityStatus,
      lastDonationDate: d.lastDonationDate,
      totalDonations: d.totalDonations,
      eligibleAfter: d.eligibleAfter,
      profileImage: d.profileImage,
      medicalNotes: d.medicalNotes
    }));

    res.json(result);
  } catch (err) {
    console.error("Search error:", err);
    res.status(500).json({ message: "Server error during search" });
  }
});

// @route   PUT /api/donors/availability
// @desc    Toggle donor availability status
router.put("/availability", authMiddleware, async (req, res) => {
  try {
    const { status } = req.body;
    if (!["Available", "Busy", "Temporarily unavailable"].includes(status)) {
      return res.status(400).json({ message: "Invalid status value" });
    }

    const user = await User.findById(req.user._id);
    user.availabilityStatus = status;
    await user.save();

    res.json({
      message: "Availability status updated successfully",
      availabilityStatus: user.availabilityStatus
    });
  } catch (err) {
    console.error("Availability update error:", err);
    res.status(500).json({ message: "Server error updating status" });
  }
});

// @route   PUT /api/donors/profile/update
// @desc    Update donor profile details (profile image, phone number, address, medical notes)
router.put("/profile/update", authMiddleware, async (req, res) => {
  try {
    const { profileImage, phone, address, medicalNotes } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Update fields if provided
    if (profileImage !== undefined) user.profileImage = profileImage;
    if (phone !== undefined) user.phone = phone;
    if (address !== undefined) user.address = address;
    if (medicalNotes !== undefined) user.medicalNotes = medicalNotes;

    await user.save();

    res.json({
      message: "Profile updated successfully!",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        studentId: user.studentId,
        department: user.department,
        session: user.session,
        bloodGroup: user.bloodGroup,
        gender: user.gender,
        phone: user.phone,
        address: user.address || "",
        role: user.role,
        availabilityStatus: user.availabilityStatus,
        lastDonationDate: user.lastDonationDate,
        totalDonations: user.totalDonations,
        eligibleAfter: user.eligibleAfter,
        profileImage: user.profileImage,
        medicalNotes: user.medicalNotes
      }
    });
  } catch (err) {
    console.error("Profile update error:", err);
    res.status(500).json({ message: "Server error updating profile details" });
  }
});

// @route   POST /api/donors/donate-today
// @desc    Log a new donation today (Smart Eligibility calculation)
router.post("/donate-today", authMiddleware, async (req, res) => {
  try {
    const donationDate = new Date();
    const donor = await User.findById(req.user._id);

    // Calculate eligible after (90 days)
    const eligibleAfter = new Date();
    eligibleAfter.setDate(donationDate.getDate() + 90);

    // Create Donation Record (Pending Admin Approval)
    const donation = await Donation.create({
      donorId: donor._id,
      donationDate: donationDate,
      verificationStatus: "Pending",
      notes: req.body.notes || "Logged by donor"
    });

    // Update user profile details
    donor.lastDonationDate = donationDate;
    donor.eligibleAfter = eligibleAfter;
    donor.totalDonations = (donor.totalDonations || 0) + 1;
    await donor.save();

    // Trigger badge award evaluation
    const io = req.app.get("socketio");
    await checkAndAssignBadges(donor, io);

    // Create notification
    await Notification.create({
      userId: donor._id,
      title: "Donation Logged!",
      message: `Your donation on ${donationDate.toLocaleDateString()} has been logged. Next eligibility starts in 90 days.`,
      type: "Eligibility"
    });

    res.json({
      message: "Donation logged successfully! Next eligibility calculated.",
      donation,
      user: {
        id: donor._id,
        lastDonationDate: donor.lastDonationDate,
        totalDonations: donor.totalDonations,
        eligibleAfter: donor.eligibleAfter
      }
    });

  } catch (err) {
    console.error("Donate-today error:", err);
    res.status(500).json({ message: "Server error logging donation" });
  }
});

// @route   GET /api/donors/leaderboard
// @desc    Get top donors (Gamification Leaderboard)
router.get("/leaderboard", async (req, res) => {
  try {
    const donors = await User.find({ role: "Donor" });
    const sorted = donors
      .sort((a, b) => (b.totalDonations || 0) - (a.totalDonations || 0))
      .slice(0, 10) // top 10
      .map(d => ({
        id: d._id,
        name: d.name,
        department: d.department,
        session: d.session,
        bloodGroup: d.bloodGroup,
        totalDonations: d.totalDonations || 0,
        profileImage: d.profileImage
      }));

    res.json(sorted);
  } catch (err) {
    console.error("Leaderboard error:", err);
    res.status(500).json({ message: "Server error fetching leaderboard" });
  }
});

// @route   GET /api/donors/profile/:id
// @desc    Get donor profile & timeline
router.get("/profile/:id", async (req, res) => {
  try {
    const donor = await User.findById(req.params.id);
    if (!donor) {
      return res.status(404).json({ message: "Donor not found" });
    }

    const donations = await Donation.find({ donorId: donor._id }).sort({ donationDate: -1 });
    const achievements = await Achievement.find({ userId: donor._id }).sort({ earnedAt: -1 });

    res.json({
      donor: {
        id: donor._id,
        name: donor.name,
        email: donor.email,
        studentId: donor.studentId,
        department: donor.department,
        session: donor.session,
        bloodGroup: donor.bloodGroup,
        gender: donor.gender,
        phone: donor.phone,
        address: donor.address || "",
        availabilityStatus: donor.availabilityStatus,
        lastDonationDate: donor.lastDonationDate,
        totalDonations: donor.totalDonations,
        eligibleAfter: donor.eligibleAfter,
        profileImage: donor.profileImage,
        medicalNotes: donor.medicalNotes
      },
      donations,
      achievements
    });
  } catch (err) {
    console.error("Profile error:", err);
    res.status(500).json({ message: "Server error fetching profile" });
  }
});

// @route   GET /api/donors/achievements/me
// @desc    Get my achievements/badges
router.get("/achievements/me", authMiddleware, async (req, res) => {
  try {
    const achievements = await Achievement.find({ userId: req.user._id }).sort({ earnedAt: -1 });
    res.json(achievements);
  } catch (err) {
    console.error("Achievements error:", err);
    res.status(500).json({ message: "Server error fetching achievements" });
  }
});

module.exports = router;
