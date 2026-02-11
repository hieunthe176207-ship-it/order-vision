import express from "express";
import multer from "multer";
import cors from "cors";
import OpenAI from "openai";
import dotenv from "dotenv";
dotenv.config();

const app = express();
app.use(cors());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";

/**
 * Prompt: yêu cầu model trả về danh sách số kèm bbox x/y (0..1)
 * để backend tự gom cột (không phụ thuộc "left/right").
 */
const PROMPT = `
Bạn là trợ lý đọc số để tính tiền bán hàng từ ảnh ghi tay.
MỤC TIÊU: ĐỌC SỐ CHÍNH XÁC, KHÔNG ĐOÁN.

NHIỆM VỤ:
1) Trích xuất TẤT CẢ các con số viết tay nhìn thấy rõ trong ảnh (0–99999).
2) Với mỗi số, trả về:
   - value: số nguyên
   - bbox: {x, y, w, h} theo tỉ lệ 0..1 (x,y là góc trái trên)
   - conf: độ tin cậy 0..100 (ước lượng)
3) Nếu có ký tự gây mơ hồ (ví dụ không rõ số), nếu mà số đó có dấu gạch ngang qua cũng không đưa vào (trường hợp này cần đưa vào ambiguous mà vẫn tính tiếp) , KHÔNG đưa vào items; đưa vào ambiguous kèm mô tả vị trí.

QUY TẮC:
- Bỏ qua chữ, ký hiệu, gạch chân; bỏ dấu chấm/nháy sau số (ví dụ "50." => 50).
- Nếu số bị che/mờ/không chắc -> ambiguous.
- Chỉ xuất JSON đúng schema bên dưới. KHÔNG thêm chữ ngoài JSON.

OUTPUT JSON SCHEMA:
{
  "items": [
    { "value": 50, "bbox": {"x":0.12,"y":0.20,"w":0.08,"h":0.05}, "conf": 90 }
  ],
  "ambiguous": [
    { "text":"52 hay 32", "hint":"gần giữa trang, cột phải", "bbox":{"x":0.70,"y":0.40,"w":0.08,"h":0.05} }
  ]
}
`.trim();

/** helper: sum */
function sum(arr) {
  return arr.reduce((a, b) => a + b, 0);
}

/**
 * Gom cột theo x của bbox (tính theo centerX).
 * - Sort theo centerX
 * - Tách cột khi khoảng cách > threshold
 * threshold dùng theo tỉ lệ ảnh (0..1) => khoảng 0.12 khá ổn
 */
function groupIntoColumns(items) {
  if (!items.length) return [];

  const withCenters = items.map((it) => {
    const { x, y, w, h } = it.bbox;
    const cx = x + w / 2;
    const cy = y + h / 2;
    return { ...it, cx, cy };
  });

  withCenters.sort((a, b) => a.cx - b.cx);

  const threshold = 0.12; // khoảng cách ngang để tách cột (0..1). có thể chỉnh 0.10-0.18
  const cols = [];
  let current = [withCenters[0]];

  for (let i = 1; i < withCenters.length; i++) {
    const gap = withCenters[i].cx - withCenters[i - 1].cx;
    if (gap > threshold) {
      cols.push(current);
      current = [withCenters[i]];
    } else {
      current.push(withCenters[i]);
    }
  }
  cols.push(current);

  // sort từng cột theo y (trên xuống)
  const result = cols.map((col, idx) => {
    const sortedY = [...col].sort((a, b) => a.cy - b.cy);
    const numbers = sortedY.map((x) => x.value);
    return {
      col_index: idx + 1,
      numbers,
      sum: sum(numbers),
    };
  });

  return result;
}

/**
 * Parse JSON an toàn: model đôi khi trả kèm ```json ... ```
 */
function safeJsonParse(text) {
  const t = (text || "").trim();

  // remove ```json fences if any
  const cleaned = t
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  return JSON.parse(cleaned);
}

app.post("/api/solve", upload.single("image"), async (req, res) => {
  try {
    if (!req.file?.buffer) {
      return res.status(400).json({ ok: false, error: "No image uploaded" });
    }

    // Để giảm phí: nén ảnh nhẹ bằng cách gửi JPEG gốc (dataUrl)
    const b64 = req.file.buffer.toString("base64");
    const mime = req.file.mimetype || "image/jpeg";
    const dataUrl = `data:${mime};base64,${b64}`;

    const response = await client.responses.create({
      model: MODEL,
      // Giảm lan man: ép trả JSON ngắn
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: PROMPT },
            { type: "input_image", image_url: dataUrl },
          ],
        },
      ],
    });

    const out = response.output_text;

    let data;
    try {
      data = safeJsonParse(out);
    } catch (e) {
      return res.status(500).json({
        ok: false,
        error: "Model output was not valid JSON",
        raw: out,
      });
    }

    // Validate tối thiểu
    const items = Array.isArray(data.items) ? data.items : [];
    const ambiguous = Array.isArray(data.ambiguous) ? data.ambiguous : [];

    // Lọc item lỗi bbox/value
    const cleanItems = items
      .filter((it) => Number.isInteger(it.value) && it.value >= 0 && it.value <= 99999)
      .filter(
        (it) =>
          it.bbox &&
          typeof it.bbox.x === "number" &&
          typeof it.bbox.y === "number" &&
          typeof it.bbox.w === "number" &&
          typeof it.bbox.h === "number"
      );

    // Gom cột ở backend (không phụ thuộc left/right)
    const columns = groupIntoColumns(cleanItems);

    // Tổng chung do backend tính (chắc chắn đúng theo số đã liệt kê)
    const grand_total = columns.reduce((a, c) => a + c.sum, 0);

    // (tuỳ chọn) báo nếu có item confidence thấp (gợi ý chụp lại)
    const lowConf = cleanItems.filter((it) => typeof it.conf === "number" && it.conf < 70).length;

    return res.json({
      ok: true,
      columns,
      grand_total,
      ambiguous,
      stats: {
        detected: cleanItems.length,
        low_conf_count: lowConf,
        model: MODEL,
      },
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message || "Server error" });
  }
});

app.listen(3000, () => console.log("Server running http://localhost:3000"));
