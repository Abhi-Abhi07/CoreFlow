import express from "express";
import rateLimit from "express-rate-limit";
import { changePassword, forgotPassword, login, logout, refreshToken, register, reVerify, verify, verifyOTP } from "../controllers/authController.js";

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15,                  // Limit each IP to 15 sensitive auth requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests. Please try again later.",
  },
});

// Authentication and Verification Endpoints
router.post("/register", register);
router.post("/verify", verify);
router.post("/re-verify", authLimiter, reVerify);
router.post("/login", authLimiter, login);
router.post("/refresh", refreshToken);
router.post("/logout", logout);

// Password Management Endpoints
router.post("/forgot-password", authLimiter, forgotPassword);
router.post("/verify-otp/:email", authLimiter, verifyOTP);
router.post("/change-password/:email", authLimiter, changePassword);

export default router;