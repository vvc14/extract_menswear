// A small copy for card and thumbnail slots, so phones don't download 1000px photos for a 150px box.
// Local catalogue photos have a pre-made 480px WebP beside them; Cloudinary uploads are resized on the fly.
export function srcSetFor(url) {
    if (!url) return undefined;
    if (/^\/images\/(shirts|trousers)\/[^/]+\.jpg$/.test(url)) {
        return `${url.replace(/\.jpg$/, "-480.webp")} 480w, ${url} 1000w`;
    }
    if (/^https:\/\/res\.cloudinary\.com\/.+\/image\/upload\//.test(url)) {
        return `${url.replace("/image/upload/", "/image/upload/f_auto,q_auto,w_480/")} 480w, ${url} 1000w`;
    }
    return undefined;
}
