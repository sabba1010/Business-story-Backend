import mongoose from 'mongoose';

const pcBuildSchema = new mongoose.Schema(
  {
    shareCode: { type: String, required: true, unique: true, index: true },
    name: { type: String, default: 'My Custom PC Build', trim: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // Supports multiple items per slot (arrays) as well as legacy single-item objects
    components: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    totalPrice: { type: Number, default: 0 },
    estimatedWattage: { type: Number, default: 0 },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

export default mongoose.model('PcBuild', pcBuildSchema);
