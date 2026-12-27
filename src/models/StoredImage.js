import mongoose from 'mongoose';

const storedImageSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true },
    contentType: { type: String, enum: ['image/jpeg'], required: true },
  },
  { timestamps: true }
);

export default mongoose.model('StoredImage', storedImageSchema);
