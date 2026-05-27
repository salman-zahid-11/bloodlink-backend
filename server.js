const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const cors = require("cors");
const dotenv = require("dotenv");
const QRCode = require("qrcode");

const connectDB = require("./config/db");
const { User, Donation, Request, Notification } = require("./models/models");
const { authMiddleware } = require("./middleware/authMiddleware");

// Load Environment variables
dotenv.config();

const app = express();
const server = http.createServer(app);

// CORS setup - Update for production
const allowedOrigins = process.env.ALLOWED_ORIGINS 
  ? process.env.ALLOWED_ORIGINS.split(',') 
  : ['http://localhost:4200', 'http://localhost:3000'];

app.use(cors({
  origin: function(origin, callback) {
    // Allow requests with no origin (like mobile apps, curl, postman)
    if (!origin) return callback(null, true);
    if (allowedOrigins.indexOf(origin) !== -1 || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      console.log('Origin blocked:', origin);
      callback(null, true); // Still allow for testing, change to false in production
    }
  },
  methods: ["GET", "POST", "PUT", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true
}));

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));

// Health check endpoint for Render (prevents 502 errors)
app.get("/health", (req, res) => {
  res.status(200).json({ 
    status: "healthy", 
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Set up Socket.IO
const io = socketIo(server, {
  cors: {
    origin: "*", // Allow all origins for socket (configure properly in production)
    methods: ["GET", "POST"],
    credentials: true
  },
  // Added for better stability on Render
  pingTimeout: 60000,
  pingInterval: 25000
});

// Socket.IO Connection Handler
io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  // Authenticated users register their user IDs to join private notification rooms
  socket.on("register-donor", (userId) => {
    if (userId) {
      socket.join(userId.toString());
      console.log(`Socket ${socket.id} registered to room: ${userId}`);
    }
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });
});

// Attach Socket.IO instance to app for routes accessibility
app.set("socketio", io);

// Define Extra Backend Routes directly in server.js for simplicity

// @route   GET /api/public-stats
// @desc    Get overall stats for homepage
app.get("/api/public-stats", async (req, res) => {
  try {
    const totalDonors = await User.countDocuments({ role: "Donor" });
    const activeRequests = await Request.countDocuments({ status: "Active" });
    
    // For approved donations, count from DB
    const donations = await Donation.find({ verificationStatus: "Approved" });
    const totalDonations = donations.length;

    res.json({
      totalDonors,
      activeRequests,
      totalDonations,
      livesSaved: totalDonations * 3
    });
  } catch (err) {
    console.error("Public stats error:", err);
    res.status(500).json({ message: "Server error fetching stats" });
  }
});

// @route   GET /api/donors/qr/:id
// @desc    Generate QR Code representing Donor Verification Card
app.get("/api/donors/qr/:id", async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const qrData = JSON.stringify({
      appName: "BloodLink",
      id: user._id,
      name: user.name,
      studentId: user.studentId,
      department: user.department,
      bloodGroup: user.bloodGroup,
      phone: user.phone,
      email: user.email,
      role: user.role
    });

    const dataUrl = await QRCode.toDataURL(qrData, {
      color: {
        dark: "#D32F2F", // Red qr code grid
        light: "#FFFFFF" // White background
      },
      width: 300,
      margin: 1
    });

    res.json({ qrCode: dataUrl });
  } catch (err) {
    console.error("QR Generation error:", err);
    res.status(500).json({ message: "Error generating QR card" });
  }
});

// @route   GET /api/notifications
// @desc    Fetch notifications for authenticated user
app.get("/api/notifications", authMiddleware, async (req, res) => {
  try {
    const notifications = await Notification.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30);
    res.json(notifications);
  } catch (err) {
    console.error("Fetch notifications error:", err);
    res.status(500).json({ message: "Server error fetching notifications" });
  }
});

// @route   PUT /api/notifications/read/:id
// @desc    Mark a notification as read
app.put("/api/notifications/read/:id", authMiddleware, async (req, res) => {
  try {
    const notification = await Notification.findById(req.params.id);
    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }
    notification.read = true;
    await notification.save();
    res.json(notification);
  } catch (err) {
    console.error("Read notification error:", err);
    res.status(500).json({ message: "Server error marking notification as read" });
  }
});

// Register Core Routers
app.use("/api/auth", require("./routes/auth"));
app.use("/api/donors", require("./routes/donors"));
app.use("/api/requests", require("./routes/requests"));
app.use("/api/admin", require("./routes/admin"));

// Welcome route
app.get("/", (req, res) => {
  res.send("BloodLink Real-time Blood Donor Management API is running.");
});

// 404 handler for undefined routes
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.method} ${req.url} not found` });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Global error:", err.stack);
  res.status(500).json({ 
    message: "Something went wrong on the server",
    error: process.env.NODE_ENV === 'development' ? err.message : {}
  });
});

// Start Database & Listen
const PORT = process.env.PORT || 5000;

async function bootstrap() {
  try {
    await connectDB();
    console.log("[DATABASE] MongoDB connected successfully");
    
    server.listen(PORT, () => {
      console.log(`[SERVER] BloodLink backend running on port ${PORT}`);
      console.log(`[SERVER] Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`[SERVER] Health check: http://localhost:${PORT}/health`);
    });
  } catch (error) {
    console.error("[BOOTSTRAP ERROR] Failed to start server:", error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, closing server...');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

bootstrap();