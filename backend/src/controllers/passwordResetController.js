const crypto = require("crypto");
const { Op } = require("sequelize");
const PasswordResetToken = require("../models/PasswordResetToken");
const User = require("../models/User");
const { passwordResetTemplate, sendMail } = require("../utils/mailer");

const TOKEN_TTL_MINUTES = 60;

// Always answer /forgot-password with the same message. Saying "no such account"
// would turn the endpoint into an oracle for which emails are registered.
const GENERIC_RESPONSE = {
  message: "If that email is registered, a password reset link has been sent."
};

function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function resetLink(rawToken) {
  const base = (process.env.CLIENT_ORIGIN || "http://localhost:3000").split(",")[0].trim().replace(/\/$/, "");
  return `${base}/reset-password?token=${rawToken}`;
}

async function forgotPassword(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const user = await User.findOne({ where: { email } });

    // Unknown address, or a suspended account: respond identically and stop.
    if (!user || user.status !== "active") {
      return res.json(GENERIC_RESPONSE);
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    await User.sequelize.transaction(async (transaction) => {
      await User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE });
      await PasswordResetToken.update({ usedAt: new Date() }, { where: { userId: user.id, usedAt: null }, transaction });
      await PasswordResetToken.create({
        userId: user.id,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + TOKEN_TTL_MINUTES * 60 * 1000)
      }, { transaction });
    });

    await sendMail({
      to: user.email,
      ...passwordResetTemplate({
        name: user.name,
        link: resetLink(rawToken),
        minutes: TOKEN_TTL_MINUTES
      })
    }).catch(() => console.error("Password reset email delivery failed"));

    res.json(GENERIC_RESPONSE);
  } catch (error) {
    next(error);
  }
}

async function resetPassword(req, res, next) {
  try {
    const { token, password } = req.body;

    const tokenHash = hashToken(String(token));
    const candidate = await PasswordResetToken.findOne({ where: { tokenHash }, attributes: ["userId"] });
    const completed = candidate && await User.sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(candidate.userId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!user || user.status !== "active") return false;
      const record = await PasswordResetToken.findOne({
        where: { tokenHash, usedAt: null, expiresAt: { [Op.gt]: new Date() } }, transaction
      });
      if (!record) return false;
      await user.update({ password, sessionVersion: user.sessionVersion + 1 }, { transaction });
      await PasswordResetToken.update({ usedAt: new Date() }, { where: { userId: user.id, usedAt: null }, transaction });
      return true;
    });
    if (!completed) {
      return res.status(400).json({ message: "This reset link is invalid or has expired. Request a new one." });
    }

    res.json({ message: "Password updated. You can now log in with your new password." });
  } catch (error) {
    next(error);
  }
}

module.exports = { forgotPassword, resetPassword };
