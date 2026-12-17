/**
 * Lấy tọa độ GPS hiện tại của trình duyệt (không chặn nếu trình duyệt từ chối hoặc timeout 3s).
 */
export const getCurrentPositionOptional = (timeoutMs = 3000) =>
  new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({});
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
      },
      () => resolve({}),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
    );
  });
