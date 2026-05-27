const express = require("express");
const router = express.Router();
const { User, Donation, Request, Notification, Achievement } = require("../models/models");
const { authMiddleware, adminMiddleware } = require("../middleware/authMiddleware");

// Apply auth and admin checks to all admin routes
router.use(authMiddleware);
router.use(adminMiddleware);

// @route   GET /api/admin/users
// @desc    Get all users for management
router.get("/users", async (req, res) => {
  try {
    const users = await User.find().sort({ createdAt: -1 });
    // Exclude password field
    const mapped = users.map(u => ({
      id: u._id,
      name: u.name,
      email: u.email,
      studentId: u.studentId,
      department: u.department,
      session: u.session,
      bloodGroup: u.bloodGroup,
      gender: u.gender,
      phone: u.phone,
      role: u.role,
      availabilityStatus: u.availabilityStatus,
      lastDonationDate: u.lastDonationDate,
      totalDonations: u.totalDonations,
      eligibleAfter: u.eligibleAfter,
      createdAt: u.createdAt
    }));
    res.json(mapped);
  } catch (err) {
    console.error("Fetch users error:", err);
    res.status(500).json({ message: "Server error fetching users" });
  }
});

// @route   DELETE /api/admin/users/:id
// @desc    Delete a user account
router.delete("/users/:id", async (req, res) => {
  try {
    if (req.user._id.toString() === req.params.id) {
      return res.status(400).json({ message: "You cannot delete your own admin account" });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Delete associated items
    await User.deleteMany({ _id: user._id });
    await Donation.deleteMany({ donorId: user._id });
    await Request.deleteMany({ requesterId: user._id });
    await Notification.deleteMany({ userId: user._id });
    await Achievement.deleteMany({ userId: user._id });

    res.json({ message: `User "${user.name}" and all their records deleted successfully.` });
  } catch (err) {
    console.error("Delete user error:", err);
    res.status(500).json({ message: "Server error deleting user" });
  }
});

// @route   GET /api/admin/donations/pending
// @desc    Get all pending donations for verification
router.get("/donations/pending", async (req, res) => {
  try {
    const pending = await Donation.find({ verificationStatus: "Pending" }).sort({ donationDate: -1 });

    // Populate donor details manually for fallback support
    const result = [];
    for (const don of pending) {
      const donor = await User.findById(don.donorId);
      result.push({
        id: don._id,
        donationDate: don.donationDate,
        verificationStatus: don.verificationStatus,
        notes: don.notes,
        donor: donor ? {
          id: donor._id,
          name: donor.name,
          email: donor.email,
          studentId: donor.studentId,
          department: donor.department,
          bloodGroup: donor.bloodGroup
        } : null
      });
    }

    res.json(result);
  } catch (err) {
    console.error("Fetch pending donations error:", err);
    res.status(500).json({ message: "Server error fetching donations" });
  }
});

// @route   PUT /api/admin/donations/verify/:id
// @desc    Verify a logged donation
router.put("/donations/verify/:id", async (req, res) => {
  try {
    const { status } = req.body; // "Approved" or "Rejected"
    if (!["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({ message: "Invalid status, must be Approved or Rejected" });
    }

    const donation = await Donation.findById(req.params.id);
    if (!donation) {
      return res.status(404).json({ message: "Donation record not found" });
    }

    donation.verificationStatus = status;
    donation.verifiedBy = req.user._id;
    await donation.save();

    const donor = await User.findById(donation.donorId);
    if (donor) {
      if (status === "Approved") {
        // Create announcement / notice
        await Notification.create({
          userId: donor._id,
          title: "Donation Approved!",
          message: `Your donation on ${new Date(donation.donationDate).toLocaleDateString()} has been verified by the administrator. Thank you for saving lives!`,
          type: "Milestone"
        });

        // Trigger Socket if online
        const io = req.app.get("socketio");
        if (io) {
          io.to(donor._id.toString()).emit("notification", {
            title: "Donation Approved!",
            message: `Your donation on ${new Date(donation.donationDate).toLocaleDateString()} has been verified.`,
            type: "Milestone"
          });
        }
      } else {
        // If rejected, decrement totalDonations and adjust dates
        donor.totalDonations = Math.max(0, (donor.totalDonations || 0) - 1);
        donor.eligibleAfter = new Date(); // Re-enable availability
        await donor.save();

        await Notification.create({
          userId: donor._id,
          title: "Donation Log Rejected",
          message: "Your self-logged donation record was rejected by the admin. Contact support if this was a mistake.",
          type: "Announcement"
        });
      }
    }

    res.json({ message: `Donation record has been ${status.toLowerCase()} successfully`, donation });
  } catch (err) {
    console.error("Verify donation error:", err);
    res.status(500).json({ message: "Server error verifying donation" });
  }
});

// @route   POST /api/admin/announcement
// @desc    Dispatch a global announcement notification
router.post("/announcement", async (req, res) => {
  try {
    const { title, message } = req.body;
    if (!title || !message) {
      return res.status(400).json({ message: "Title and message are required" });
    }

    // Save notifications for all users
    const allUsers = await User.find();
    for (const u of allUsers) {
      await Notification.create({
        userId: u._id,
        title,
        message,
        type: "Announcement"
      });
    }

    // Emit live socket event
    const io = req.app.get("socketio");
    if (io) {
      io.emit("announcement", { title, message, date: new Date() });
    }

    res.json({ message: "Announcement dispatched successfully to all users" });
  } catch (err) {
    console.error("Announcement error:", err);
    res.status(500).json({ message: "Server error sending announcement" });
  }
});

// @route   GET /api/admin/stats
// @desc    Fetch statistical summaries and charts data
router.get("/stats", async (req, res) => {
  try {
    const totalDonors = await User.countDocuments({ role: "Donor" });
    const totalRecipients = await User.countDocuments({ role: "Recipient" });

    // Active donors (Available & Eligible)
    const donors = await User.find({ role: "Donor" });
    const today = new Date();
    const activeAvailableDonors = donors.filter(
      d => d.availabilityStatus === "Available" && (!d.eligibleAfter || new Date(d.eligibleAfter) <= today)
    ).length;

    // Total donations verified vs all
    const donations = await Donation.find();
    const totalDonations = donations.filter(d => d.verificationStatus === "Approved").length;
    const pendingDonations = donations.filter(d => d.verificationStatus === "Pending").length;

    // Blood group distributions
    const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
    const bloodGroupStats = {};
    bloodGroups.forEach(bg => {
      bloodGroupStats[bg] = donors.filter(d => d.bloodGroup === bg).length;
    });

    // Emergency requests stats
    const activeRequests = await Request.countDocuments({ status: "Active" });
    const fulfilledRequests = await Request.countDocuments({ status: "Fulfilled" });

    // Mock trend chart data (last 6 months)
    const months = ["Dec", "Jan", "Feb", "Mar", "Apr", "May"];
    const chartDonations = [12, 19, 15, 24, 29, 35]; // seeds + realistic progression

    res.json({
      summary: {
        totalDonors,
        totalRecipients,
        activeAvailableDonors,
        totalDonations,
        pendingDonations,
        activeRequests,
        fulfilledRequests
      },
      bloodGroups: bloodGroupStats,
      charts: {
        labels: months,
        data: chartDonations
      }
    });

  } catch (err) {
    console.error("Fetch stats error:", err);
    res.status(500).json({ message: "Server error fetching stats" });
  }
});

module.exports = router;
