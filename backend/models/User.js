const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Not required anymore: someone who signs up with Google may not set a password.
    // They can add one later in Settings.
    password: { type: String, minlength: 6, select: false },
    // false only for Google sign-ups that never set a password (older accounts: missing = has one)
    passwordSet: { type: Boolean },
    googleId: { type: String, index: true, sparse: true }, // Google's id for this person ("sub")
    emailVerified: { type: Boolean, default: false }, // true once Google confirmed the Gmail is real

    // HCI: preferences persisted in the DB so they follow the user across devices
    theme: { type: String, enum: ['dark', 'light'], default: 'dark' },
    avatarUrl: { type: String, default: '' }, // Cloudinary URL or small resized image (data URL)

    // Friends: a request has to be accepted before two people become friends
    friends: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // accepted friends
    incomingRequests: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // they asked me
    outgoingRequests: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // I asked them

    // Settings page (profile menu > Settings)
    settings: {
      // Who can see me on the leaderboard: everyone, only my friends, or nobody
      leaderboardVisibility: { type: String, enum: ['public', 'friends', 'private'], default: 'public' },
      searchableByEmail: { type: Boolean, default: true }, // can people find me by my Gmail?
      allowTaskSharing: { type: Boolean, default: true }, // can friends add me to their tasks?
    },

    // Gamification
    xp: { type: Number, default: 0 },
    level: { type: Number, default: 1 },
    tasksOnTime: { type: Number, default: 0 }, // total tasks completed on time
    totalOverdue: { type: Number, default: 0 }, // total tasks that ever went overdue
    winStreak: { type: Number, default: 0 },
    loseStreak: { type: Number, default: 0 },
    badges: { type: [String], default: [] },

    // roaster.ai
    riskLevel: { type: String, enum: ['Mild', 'Medium', 'Savage'], default: 'Mild' },
    roasterMuted: { type: Boolean, default: false },
    roastsReceived: { type: Number, default: 0 }, // shown in the Hall of Shame
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (!this.isModified('password') || !this.password) return;
  this.password = await bcrypt.hash(this.password, 10);
  this.passwordSet = true;
});

userSchema.methods.matchPassword = function (typed) {
  if (!this.password) return Promise.resolve(false); // Google-only account
  return bcrypt.compare(typed, this.password);
};

// Older accounts were made before "settings" existed: fill in the defaults
userSchema.methods.getSettings = function () {
  const s = this.settings || {};
  return {
    leaderboardVisibility: s.leaderboardVisibility || 'public',
    searchableByEmail: s.searchableByEmail !== false,
    allowTaskSharing: s.allowTaskSharing !== false,
  };
};

module.exports = mongoose.model('User', userSchema);
