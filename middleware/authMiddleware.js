const jwt = require("jsonwebtoken");
const { User } = require("../models/models");

const JWT_SECRET = process.env.JWT_SECRET || "bloodlink_secret_key_12345";

async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "No token provided, authorization denied" });
  }

  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(401).json({ message: "User no longer exists" });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: "Token is not valid" });
  }
}

function adminMiddleware(req, res, next) {
  if (req.user && req.user.role === "Admin") {
    next();
  } else {
    res.status(403).json({ message: "Access denied. Admin role required" });
  }
}

module.exports = {
  authMiddleware,
  adminMiddleware,
  JWT_SECRET
};
