import mongoose from 'mongoose';

const announcementSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 220 },
    link: { type: String, default: '', trim: true },
    active: { type: Boolean, default: true },
    priority: { type: Number, default: 0, min: 0 },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
  },
  { timestamps: true }
);

announcementSchema.index({ active: 1, priority: -1, createdAt: -1 });

export default mongoose.model('Announcement', announcementSchema);
