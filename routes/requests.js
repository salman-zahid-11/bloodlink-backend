const express = require("express");
const router = express.Router();
const { Request, User, Notification } = require("../models/models");
const { authMiddleware } = require("../middleware/authMiddleware");

// Blood Compatibility Chart (Donor -> Recipient compatibility check)
// Returns list of blood groups that can receive from the donorGroup
function getCompatibleRecipients(donorGroup) {
  const chart = {
    "O-": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
    "O+": ["O+", "A+", "B+", "AB+"],
    "A-": ["A-", "A+", "AB-", "AB+"],
    "A+": ["A+", "AB+"],
    "B-": ["B-", "B+", "AB-", "AB+"],
    "B+": ["B+", "AB+"],
    "AB-": ["AB-", "AB+"],
    "AB+": ["AB+"]
  };
  return chart[donorGroup] || [];
}

// Recipient -> Donor compatibility check
// Returns list of donor blood groups compatible with the recipientGroup
function getCompatibleDonors(recipientGroup) {
  const chart = {
    "O-": ["O-"],
    "O+": ["O-", "O+"],
    "A-": ["O-", "A-"],
    "A+": ["O-", "O+", "A-", "A+"],
    "B-": ["O-", "B-"],
    "B+": ["O-", "O+", "B-", "B+"],
    "AB-": ["O-", "A-", "B-", "AB-"],
    "AB+": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"]
  };
  return chart[recipientGroup] || [];
}

// @route   GET /api/requests/active
// @desc    Get all active emergency blood requests
router.get("/active", async (req, res) => {
  try {
    const activeRequests = await Request.find({ status: "Active" }).sort({ createdAt: -1 });
    res.json(activeRequests);
  } catch (err) {
    console.error("Fetch requests error:", err);
    res.status(500).json({ message: "Server error fetching requests" });
  }
});

// @route   POST /api/requests/create
// @desc    Create an emergency SOS blood request and notify matching donors
router.post("/create", authMiddleware, async (req, res) => {
  try {
    const { bloodGroup, hospital, location, urgency, contactPhone, notes } = req.body;

    if (!bloodGroup || !hospital || !location || !contactPhone) {
      return res.status(400).json({ message: "Missing required request fields" });
    }

    // Create the Request
    const newRequest = await Request.create({
      requesterId: req.user._id,
      bloodGroup,
      hospital,
      location,
      urgency: urgency || "Medium",
      contactPhone,
      notes: notes || "",
      status: "Active"
    });

    // Find compatible donors
    const compatibleDonorGroups = getCompatibleDonors(bloodGroup);
    const today = new Date();

    // Query available and eligible donors who match the blood compatibility list
    const potentialDonors = await User.find({
      role: "Donor",
      bloodGroup: { $in: compatibleDonorGroups },
      availabilityStatus: "Available",
      _id: { $ne: req.user._id } // Do not match the requester themselves
    });

    // Further filter by eligibility date in JS for consistency across fallback DBs
    const eligibleDonors = potentialDonors.filter(
      donor => !donor.eligibleAfter || new Date(donor.eligibleAfter) <= today
    );

    const io = req.app.get("socketio");

    // Loop through eligible matched donors and create notifications
    for (const donor of eligibleDonors) {
      const alertTitle = `EMERGENCY SOS: ${bloodGroup} Needed!`;
      const alertMsg = `A request for ${bloodGroup} has been made at ${hospital} (${location}). Urgency: ${urgency}.`;

      // Save notification to DB
      await Notification.create({
        userId: donor._id,
        title: alertTitle,
        message: alertMsg,
        type: "SOS"
      });

      // Emit real-time notification to the donor if they are connected
      if (io) {
        io.to(donor._id.toString()).emit("notification", {
          requestId: newRequest._id,
          title: alertTitle,
          message: alertMsg,
          type: "SOS",
          contactPhone,
          hospital,
          location,
          urgency
        });
      }
    }

    // Broadcast new request to the public feed
    if (io) {
      io.emit("new-emergency-request", newRequest);
    }

    res.status(201).json({
      message: "Emergency request created successfully! Matching donors notified.",
      request: newRequest,
      matchedDonorsCount: eligibleDonors.length
    });

  } catch (err) {
    console.error("Create request error:", err);
    res.status(500).json({ message: "Server error creating request" });
  }
});

// @route   PUT /api/requests/fulfill/:id
// @desc    Mark a blood request as fulfilled
router.put("/fulfill/:id", authMiddleware, async (req, res) => {
  try {
    const request = await Request.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ message: "Request not found" });
    }

    // Only requester or admin can mark as fulfilled
    if (request.requesterId.toString() !== req.user._id.toString() && req.user.role !== "Admin") {
      return res.status(403).json({ message: "Unauthorized to fulfill this request" });
    }

    request.status = "Fulfilled";
    await request.save();

    // Broadcast update to all clients
    const io = req.app.get("socketio");
    if (io) {
      io.emit("request-fulfilled", { id: request._id });
    }

    res.json({ message: "Request marked as fulfilled successfully", request });
  } catch (err) {
    console.error("Fulfill request error:", err);
    res.status(500).json({ message: "Server error fulfilling request" });
  }
});

module.exports = router;
