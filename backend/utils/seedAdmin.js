const User = require("../models/user");

/**
 * Bootstraps or promotes an admin user from server environment variables
 * (ADMIN_EMAIL + optional ADMIN_PASSWORD / ADMIN_NAME) so no manual DB edit is required.
 */
async function ensureBootstrapAdmin() {
  const adminEmail = process.env.ADMIN_EMAIL?.toLowerCase().trim();
  if (!adminEmail) {
    return { status: "skipped", reason: "ADMIN_EMAIL not set" };
  }

  const existing = await User.findOne({ email: adminEmail });
  if (existing) {
    if (existing.role !== "admin") {
      existing.role = "admin";
      await existing.save();
      return { status: "promoted", email: adminEmail };
    }
    return { status: "exists", email: adminEmail };
  }

  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword || adminPassword.length < 8) {
    return {
      status: "skipped",
      reason: "ADMIN_PASSWORD (min 8 chars) required to create new admin"
    };
  }

  const adminName = (process.env.ADMIN_NAME || "Platform Admin").trim();
  await User.create({
    name: adminName,
    email: adminEmail,
    password: adminPassword,
    role: "admin"
  });

  return { status: "created", email: adminEmail };
}

module.exports = { ensureBootstrapAdmin };
