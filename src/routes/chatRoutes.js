import express from 'express';
import SupportChat from '../models/SupportChat.js';
import { protect, adminOnly, optionalAuth } from '../middleware/auth.js';

const router = express.Router();

// ==================== CUSTOMER / GUEST ENDPOINTS ====================

// GET /api/chat/session/:sessionId — Load chat history (pass ?peek=true to check unread without clearing)
router.get('/session/:sessionId', async (req, res) => {
  try {
    const chat = await SupportChat.findOne({ sessionId: req.params.sessionId });
    if (!chat) {
      return res.json({ chat: null });
    }

    if (req.query.peek !== 'true' && chat.unreadForUser > 0) {
      chat.unreadForUser = 0;
      chat.messages.forEach((m) => {
        if (m.sender === 'admin') m.read = true;
      });
      await chat.save();
    }

    res.json({ chat });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load chat', error: err.message });
  }
});

// POST /api/chat/session/:sessionId/message — Send user message (creates conversation on first message)
router.post('/session/:sessionId/message', optionalAuth, async (req, res) => {
  try {
    const sessionId = (req.params.sessionId || '').trim();
    const { text, customerName, customerEmail, customerPhone, subject } = req.body;

    if (!sessionId || !text?.trim()) {
      return res.status(400).json({ message: 'Message text is required' });
    }

    const finalName = req.user?.name || (customerName || '').trim() || 'Guest Customer';
    const finalEmail = req.user?.email || (customerEmail || '').trim();
    const finalPhone = req.user?.phone || (customerPhone || '').trim();

    let chat = await SupportChat.findOne({ sessionId });

    if (!chat) {
      chat = await SupportChat.create({
        sessionId,
        user: req.user?._id || null,
        customerName: finalName,
        customerEmail: finalEmail,
        customerPhone: finalPhone,
        subject: (subject || '').trim() || 'General Support',
        status: 'open',
        unreadForAdmin: 1,
        unreadForUser: 0,
        lastMessageText: text.trim().slice(0, 140),
        lastMessageAt: new Date(),
        messages: [
          {
            sender: 'user',
            senderName: finalName,
            text: text.trim(),
            read: false,
          },
        ],
      });
    } else {
      if (!chat.user && req.user?._id) chat.user = req.user._id;
      if (finalName && chat.customerName === 'Guest Customer') chat.customerName = finalName;
      if (finalEmail && !chat.customerEmail) chat.customerEmail = finalEmail;
      if (finalPhone && !chat.customerPhone) chat.customerPhone = finalPhone;

      chat.messages.push({
        sender: 'user',
        senderName: chat.customerName,
        text: text.trim(),
        read: false,
      });
      chat.status = 'open';
      chat.unreadForAdmin += 1;
      chat.lastMessageText = text.trim().slice(0, 140);
      chat.lastMessageAt = new Date();
      await chat.save();
    }

    res.status(201).json({ chat });
  } catch (err) {
    res.status(500).json({ message: 'Failed to send message', error: err.message });
  }
});

// ==================== ADMIN ENDPOINTS ====================

// GET /api/chat/admin/conversations
router.get('/admin/conversations', protect, adminOnly, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status && ['open', 'resolved'].includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const conversations = await SupportChat.find(filter)
      .sort({ lastMessageAt: -1 })
      .limit(100)
      .lean();

    const totalUnread = conversations.reduce((s, c) => s + (c.unreadForAdmin || 0), 0);

    res.json({ conversations, totalUnread });
  } catch (err) {
    res.status(500).json({ message: 'Failed to load conversations', error: err.message });
  }
});

// GET /api/chat/admin/conversations/:id
router.get('/admin/conversations/:id', protect, adminOnly, async (req, res) => {
  try {
    const chat = await SupportChat.findById(req.params.id);
    if (!chat) return res.status(404).json({ message: 'Conversation not found' });

    if (chat.unreadForAdmin > 0) {
      chat.unreadForAdmin = 0;
      chat.messages.forEach((m) => {
        if (m.sender === 'user') m.read = true;
      });
      await chat.save();
    }

    res.json({ chat });
  } catch (err) {
    res.status(500).json({ message: 'Failed to open conversation', error: err.message });
  }
});

// POST /api/chat/admin/conversations/:id/reply
router.post('/admin/conversations/:id/reply', protect, adminOnly, async (req, res) => {
  try {
    const { text } = req.body;
    if (!text?.trim()) {
      return res.status(400).json({ message: 'Reply text is required' });
    }

    const chat = await SupportChat.findById(req.params.id);
    if (!chat) return res.status(404).json({ message: 'Conversation not found' });

    chat.messages.push({
      sender: 'admin',
      senderName: req.user.name || 'Business Story BD Support',
      text: text.trim(),
      read: false,
    });
    chat.unreadForAdmin = 0;
    chat.unreadForUser += 1;
    chat.status = 'open';
    chat.lastMessageText = text.trim().slice(0, 140);
    chat.lastMessageAt = new Date();
    await chat.save();

    res.status(201).json({ chat });
  } catch (err) {
    res.status(500).json({ message: 'Failed to send reply', error: err.message });
  }
});

// PUT /api/chat/admin/conversations/:id/status
router.put('/admin/conversations/:id/status', protect, adminOnly, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['open', 'resolved'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    const chat = await SupportChat.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!chat) return res.status(404).json({ message: 'Conversation not found' });
    res.json({ chat });
  } catch (err) {
    res.status(500).json({ message: 'Failed to update status', error: err.message });
  }
});

// DELETE /api/chat/admin/conversations/:id
router.delete('/admin/conversations/:id', protect, adminOnly, async (req, res) => {
  try {
    const chat = await SupportChat.findByIdAndDelete(req.params.id);
    if (!chat) return res.status(404).json({ message: 'Conversation not found' });
    res.json({ message: 'Conversation deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete conversation', error: err.message });
  }
});

export default router;
