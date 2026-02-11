import { useEffect, useRef, useState } from "react";
import "./App.css";

const API_URL = "/api/solve";

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [streamOn, setStreamOn] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [blob, setBlob] = useState(null);

  const [loading, setLoading] = useState(false);
  const [resp, setResp] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    startCamera();
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startCamera() {
    setErr("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });

      const video = videoRef.current;
      if (!video) return;

      video.srcObject = stream;

      // QUAN TRỌNG cho iOS Safari
      await video.play().catch(() => { });

      setStreamOn(true);

    } catch (e) {
      setErr("Không mở được camera. Hãy kiểm tra quyền camera.");
    }
  }

  function stopCamera() {
    const v = videoRef.current;
    const s = v?.srcObject;
    if (s && s.getTracks) s.getTracks().forEach((t) => t.stop());
    if (v) v.srcObject = null;
    setStreamOn(false);
  }

  async function capture() {
    setErr("");
    setResp(null);

    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c) return;

    const w = v.videoWidth;
    const h = v.videoHeight;
    if (!w || !h) {
      setErr("Camera chưa sẵn sàng. Thử lại.");
      return;
    }

    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.drawImage(v, 0, 0, w, h);

    const b = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.9));
    if (!b) {
      setErr("Không tạo được ảnh. Thử lại.");
      return;
    }
    setBlob(b);
    const url = URL.createObjectURL(b);
    setPreviewUrl(url);
  }

  async function send() {
    if (!blob) return;
    setLoading(true);
    setErr("");
    setResp(null);

    try {
      const fd = new FormData();
      fd.append("image", blob, "photo.jpg");

      const r = await fetch(API_URL, { method: "POST", body: fd });
      const data = await r.json();

      if (!r.ok || data?.ok === false) {
        throw new Error(data?.error || `HTTP ${r.status}`);
      }

      // ✅ response backend: { ok, columns, grand_total, ambiguous, stats }
      setResp(data);
    } catch (e) {
      setErr(e?.message || "Gửi ảnh thất bại");
    } finally {
      setLoading(false);
    }
  }

  function resetAll() {
    setResp(null);
    setErr("");
    setBlob(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
  }

  // ✅ Map theo response mới
  const columns = Array.isArray(resp?.columns) ? resp.columns : [];
  const grandTotal = typeof resp?.grand_total === "number" ? resp.grand_total : 0;

  // ambiguous backend mới là mảng object hoặc string tuỳ bạn
  const ambiguousRaw = Array.isArray(resp?.ambiguous) ? resp.ambiguous : [];
  const ambiguousText = ambiguousRaw.map((a) => {
    if (typeof a === "string") return a;
    // object: {text, hint, bbox}
    const t = a?.text ? `“${a.text}”` : "Số mơ hồ";
    const h = a?.hint ? ` - ${a.hint}` : "";
    return `${t}${h}`;
  });

  const warnAmbiguous = ambiguousText.length > 0;

  return (
    <div className="wrap">
      <header className="header">
        <h1>Chụp ảnh & Tính tổng</h1>
        <p className="sub">Dành cho ghi chép bán hàng (chữ to, dễ dùng)</p>
      </header>

      {err && <div className="alert alert-error">{err}</div>}

      {warnAmbiguous && (
        <div className="alert alert-warn">
          <div>
            <b>⚠ Có số mơ hồ:</b>
            <ul>
              {ambiguousText.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
            <div>Gợi ý: chụp lại rõ hơn (thẳng, đủ sáng, không bóng tay).</div>
          </div>
        </div>
      )}

      <div className="grid">
        <section className="card">
          <h2>Camera</h2>

          <div className="cameraBox">
            <video ref={videoRef} className="cameraVideo" autoPlay playsInline muted />
            <div className="cameraOverlay">
              <button className="btn primary big" onClick={capture} disabled={!streamOn || loading}>
                📸 CHỤP ẢNH
              </button>
            </div>
          </div>

          <div className="btnRow">
            <button className="btn" onClick={resetAll} disabled={loading}>
              🔄 Xoá kết quả
            </button>
          </div>


          <canvas ref={canvasRef} style={{ display: "none" }} />
        </section>

        <section className="card">
          <h2>Ảnh xem trước</h2>

          {previewUrl ? (
            <img className="preview" src={previewUrl} alt="preview" />
          ) : (
            <div className="empty">Chưa chụp ảnh</div>
          )}

          <div className="btnRow">
            <button className="btn primary" onClick={send} disabled={!blob || loading}>
              {loading ? "⏳ Đang xử lý..." : "⬆️ Gửi & Tính"}
            </button>
            <button className="btn" onClick={startCamera} disabled={loading}>
              🎥 Mở lại camera
            </button>
          </div>
        </section>
      </div>

      <section className="card">
        <h2>Kết quả</h2>

        {!resp ? (
          <div className="empty">Chụp ảnh rồi bấm “Gửi & Tính”.</div>
        ) : (
          <>
            <div className="totals">
              <div className="bigTotal">
                Tổng cộng: <span>{grandTotal}</span>
              </div>
              {resp?.stats && (
                <div className="sub" style={{ marginTop: 6 }}>
                  Đã đọc: {resp.stats.detected ?? 0} số • Model: {resp.stats.model}
                </div>
              )}
            </div>

            <div className="cols">
              {columns.map((col) => (
                <div className="colCard" key={col.col_index}>
                  <div className="colHead">
                    <b>Cột {col.col_index}</b>
                    <span className="pill">Tổng: {col.sum}</span>
                  </div>

                  <div className="nums">
                    {col.numbers.map((n, i) => (
                      <div className="num" key={i}>
                        {n}
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {columns.length === 0 && (
                <div className="empty">Không đọc được số nào. Hãy chụp lại rõ hơn.</div>
              )}
            </div>
          </>
        )}
      </section>

      <footer className="footer">
        <div>Mẹo chụp: để giấy thẳng, đủ sáng, chụp trọn trang, tránh bóng tay che số.</div>
      </footer>
    </div>
  );
}
