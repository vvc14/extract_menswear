import Razorpay from "razorpay";

// Keys are required; server.js refuses to start without them.
const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// razorpay@2.x defaults to Axios timeout: 0 (infinite). Bound all outbound gateway calls
// so stalled TCP connections cannot wedge checkout workers or hold guest IP locks indefinitely.
if (razorpayInstance?.api?.rq?.defaults) {
    razorpayInstance.api.rq.defaults.timeout = 15_000;
}

export default razorpayInstance;
