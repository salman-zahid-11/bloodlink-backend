const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { User } = require("../models/models");
const { JWT_SECRET, authMiddleware } = require("../middleware/authMiddleware");

// General Email Verification Helper (no longer strictly requiring .edu)
function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.toLowerCase());
}

// @route   POST /api/auth/signup
// @desc    Register a new user (Donor or Recipient)
router.post("/signup", async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      studentId,
      department,
      session,
      bloodGroup,
      gender,
      phone,
      address,
      role,
      medicalNotes
    } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ message: "A user with this email already exists" });
    }

    // Validate email structure
    if (!isValidEmail(email)) {
      return res.status(400).json({ message: "Registration requires a valid email address" });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Create user
    const newUser = await User.create({
      name,
      email: email.toLowerCase(),
      password: hashedPassword,
      studentId,
      department,
      session,
      bloodGroup,
      gender,
      phone,
      address: address || "",
      role: role || "Donor",
      availabilityStatus: "Available",
      lastDonationDate: null,
      totalDonations: 0,
      eligibleAfter: new Date(), // eligible immediately
      medicalNotes: medicalNotes || ""
    });

    // Generate JWT
    const token = jwt.sign({ userId: newUser._id, role: newUser.role }, JWT_SECRET, {
      expiresIn: "7d"
    });

    res.status(201).json({
      token,
      user: {
        id: newUser._id,
        name: newUser.name,
        email: newUser.email,
        studentId: newUser.studentId,
        department: newUser.department,
        session: newUser.session,
        bloodGroup: newUser.bloodGroup,
        gender: newUser.gender,
        phone: newUser.phone,
        address: newUser.address || "",
        role: newUser.role,
        availabilityStatus: newUser.availabilityStatus,
        lastDonationDate: newUser.lastDonationDate,
        totalDonations: newUser.totalDonations,
        eligibleAfter: newUser.eligibleAfter
      }
    });

  } catch (err) {
    console.error("Signup error:", err);
    res.status(500).json({ message: "Server error during registration" });
  }
});

// @route   POST /api/auth/login
// @desc    Authenticate user and get token
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    // Check for user
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    // Check password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    // Generate JWT
    const token = jwt.sign({ userId: user._id, role: user.role }, JWT_SECRET, {
      expiresIn: "7d"
    });

    res.json({
      token,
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
    console.error("Login error:", err);
    res.status(500).json({ message: "Server error during login" });
  }
});

// @route   GET /api/auth/me
// @desc    Get current user profile
router.get("/me", authMiddleware, async (req, res) => {
  res.json({
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      studentId: req.user.studentId,
      department: req.user.department,
      session: req.user.session,
      bloodGroup: req.user.bloodGroup,
      gender: req.user.gender,
      phone: req.user.phone,
      address: req.user.address || "",
      role: req.user.role,
      availabilityStatus: req.user.availabilityStatus,
      lastDonationDate: req.user.lastDonationDate,
      totalDonations: req.user.totalDonations,
      eligibleAfter: req.user.eligibleAfter,
      profileImage: req.user.profileImage,
      medicalNotes: req.user.medicalNotes
    }
  });
});

// @route   POST /api/auth/forgot-password
// @desc    Simulate forgot password, return a mock reset instructions
router.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(404).json({ message: "No account found with this email" });
    }

    // Generate a code for demo purposes
    const resetCode = Math.floor(100000 + Math.random() * 900000).toString();

    // In a real production app we would send an email. For this university portal,
    // we return it in the API response or store it in memory for instant demo.
    res.json({
      message: "Reset instructions simulated! A code has been generated.",
      resetCode: resetCode, // Sending it back for direct user mockup input!
      email: email
    });
  } catch (err) {
    console.error("Forgot password error:", err);
    res.status(500).json({ message: "Server error in forgot password request" });
  }
});

// @route   POST /api/auth/reset-password
// @desc    Reset password using simulated code
router.post("/reset-password", async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!code || !newPassword) {
      return res.status(400).json({ message: "Verification code and new password are required" });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    user.password = hashedPassword;
    await user.save();

    res.json({ message: "Password reset successfully. You can now log in." });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({ message: "Server error resetting password" });
  }
});

module.exports = router;
