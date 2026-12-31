/**
 * ATOM3D — Store Configuration
 * Edit the values below to personalize your 3D printing business.
 * All prices, COD advance rules, UPI details, and WhatsApp links update automatically.
 */
window.STORE_CONFIG = {
  businessName: "ATOM3D",
  tagline: "Precision 3D Prints & Custom Orders, Made in India",
  supportEmail: "atom3dstore@gmail.com",
  supportPhone: "+91 63827 52097",
  whatsappNumber: "916382752097", // Country code + number, no + or spaces
  cityState: "Chennai, Tamil Nadu",
  dispatchNote: "Dispatched in 24–72 hrs",

  // Cash on Delivery & ₹50 Advance Fee Settings
  codEnabled: true,
  codAdvanceFee: 50, // ₹50 advance payable via UPI to confirm COD order (deducted from total!)
  freeShippingThreshold: 999, // Free shipping on orders ₹999+
  standardShippingFee: 69, // Flat shipping fee below threshold
  prepaidDiscountPercent: 0, // Set e.g. 5 to give 5% off on full prepaid orders

  // UPI Payment Details (Replace with your real business UPI ID & optional QR image)
  upiId: "c.s.arjunsurya@okaxis",
  upiPayeeName: "ATOM3D",
  upiQrImagePath: "", // Optional: set to "assets/upi-qr.png" to show your real GPay/PhonePe QR image

  // Promotional Coupon Codes
  coupons: {
    FIRST10: { type: "percent", value: 10, minOrder: 399, label: "10% off orders ₹399+" },
    PRINT50: { type: "flat", value: 50, minOrder: 499, label: "₹50 off orders ₹499+" },
    FREESHIP: { type: "shipping", value: 0, minOrder: 299, label: "Free delivery on ₹299+" },
  },

  // Custom 3D Printing Quote Pricing Defaults (₹)
  customPrint: {
    baseSetupFee: 90,
    ratePerGramBase: 4.5, // Base PLA ₹/g
    materials: [
      { id: "pla", name: "PLA Matte", multiplier: 1.0, note: "Best for decor, gifts & desk items" },
      { id: "pla_plus", name: "PLA+ Tough", multiplier: 1.18, note: "Stronger everyday parts & toys" },
      { id: "petg", name: "PETG Durable", multiplier: 1.35, note: "Heat & outdoor resistant mounts" },
      { id: "tpu", name: "TPU Flexible", multiplier: 1.55, note: "Rubber-like grips, cases & dampers" },
      { id: "abs", name: "ABS Engineering", multiplier: 1.45, note: "High heat resistance for enclosures" },
      { id: "resin", name: "SLA Resin", multiplier: 2.1, note: "Ultra-smooth miniatures & jewelry" },
    ],
    qualities: [
      { id: "draft", name: "0.28 mm Draft", multiplier: 0.85, desc: "Fastest & economical" },
      { id: "standard", name: "0.20 mm Standard", multiplier: 1.0, desc: "Balanced detail & value" },
      { id: "fine", name: "0.12 mm Ultra Fine", multiplier: 1.35, desc: "Crispest surface finish" },
    ],
    colors: [
      { name: "Matte Black", hex: "#1F1F1E" },
      { name: "Arctic White", hex: "#F2F1EC" },
      { name: "Signal Orange", hex: "#E85D04" },
      { name: "Terracotta", hex: "#C26D4A" },
      { name: "Sage Grey", hex: "#7E8B82" },
      { name: "Ocean Blue", hex: "#2A5C8A" },
      { name: "Silk Gold", hex: "#C9A24B" },
    ],
  },

  // Indian States & Union Territories for checkout dropdown
  indianStates: [
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
    "Delhi (NCT)", "Goa", "Gujarat", "Haryana", "Himachal Pradesh",
    "Jammu & Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh",
    "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram",
    "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan",
    "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh",
    "Uttarakhand", "West Bengal"
  ],

  // Pre-seeded Demo Order so customers can try Track Order immediately
  demoOrders: [
    {
      id: "LC-2026-1001",
      createdAt: "2026-12-25T14:20:00+05:30",
      statusIndex: 2, // 0 Placed, 1 Payment Verified, 2 3D Printing, 3 Quality Check, 4 Shipped, 5 Delivered
      paymentVerified: true,
      customerName: "Aarav Sharma",
      phone: "98XXXXXX42",
      email: "aarav.demo@example.com",
      addressLine1: "Flat 204, Skyline Heights, FC Road (Demo)",
      landmark: "Near Goodluck Chowk",
      cityName: "Pune",
      stateName: "Maharashtra",
      pincode: "411004",
      address: "Flat 204, Skyline Heights, FC Road (Demo), Landmark: Near Goodluck Chowk, Pune, Maharashtra - 411004",
      city: "Pune, Maharashtra",
      paymentMethod: "cod",
      subtotal: 798,
      discount: 0,
      shipping: 50,
      total: 848,
      advanceAmount: 50,
      balanceDue: 798,
      utr: "635912840519",
      items: [
        { name: "Articulated Crystal Dragon", qty: 1, color: "Silk Copper-Orange", size: "Medium (30 cm)", price: 549 },
        { name: "Under-Desk Cable Clips (Pack of 6)", qty: 1, color: "Matte Black", size: "Standard", price: 249 }
      ],
      eta: "Est. Delivery: 30 Dec 2026"
    }
  ]
};
