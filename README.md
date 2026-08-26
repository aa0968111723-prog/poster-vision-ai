# Poster Vision AI／文宣視覺檢測中心

上傳海報、活動文宣、IG 貼文後，系統會用**真實像素運算**（面積、顯著性、對比、構圖）加上 **Grok Vision 語意／OCR**，推估人物與標題的視覺比重，並給出帶數字的修改建議。

視線順序與熱圖一律標示為 **AI 推估**，不能代表真實眼動追蹤。

## 能做什麼

- 人物／人臉／文字／Logo／產品／主尊等元素的面積與推估注意力
- 1 秒／3 秒／5 秒熱圖（演算法推估）
- 第一、二、三眼標記
- 依文宣目的計分（活動、演講、商品、社群、校園、宗教）
- 指定主角後重算分數
- 手機縮圖、IG 貼文、限時動態可讀性
- 修改前後比較與回饋紀錄（採用／不採用／辨識錯誤）

## 架構

預覽與部署是 **TanStack Start（React + TypeScript）** 單一服務，對外提供 REST API，方便之後接 Aios。

```
瀏覽器 UI  ──REST──►  Node API
                         │
                         ├─ Python OpenCV 引擎（幾何、顯著性、YuNet 人臉、文字區）
                         ├─ JS 降級引擎（OpenCV 失敗時）
                         ├─ Grok Vision（語意標籤 + 繁中 OCR）
                         └─ SQLite（sql.js）分析紀錄與回饋
```

本沙盒無法改用 Next.js + 獨立 FastAPI 埠作為預覽入口；演算法核心仍是 Python OpenCV，API 契約與 Docker 可一鍵啟動。

## 本機開發

需要 Node 22、Python 3.10+。

```bash
python3 -m pip install -r engine/requirements.txt
python3 engine/generate_fixtures.py
npm install
npm run dev
```

可選環境變數見 `.env.example`（`XAI_API_KEY`）。未設定時語意／OCR 會降級，幾何分析仍可跑。

```bash
npm run test:vision
npm run typecheck
```

YuNet 人臉模型位於 `engine/models/face_detection_yunet_2023mar.onnx`。若缺失，人臉偵測會降級為膚色／輪廓，並在介面標示。

### Windows / macOS / Linux

- Linux：上述指令即可。
- macOS：`brew install python node`，其餘相同。
- Windows：建議 WSL2 或 Docker。原生需自行安裝 Python 並確保 `python3` 在 PATH。

## Docker

```bash
docker compose up --build
```

服務在容器內綁定 8080。請自行帶入 `XAI_API_KEY`。

## REST API

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/health` | 存活 |
| GET | `/api/models/status` | OpenCV / YuNet / Grok / SQLite |
| POST | `/api/analyze` | `multipart/form-data`：`file` + `purpose` 等；或 JSON `{ imageBase64, mime, options }` |
| GET | `/api/analyses/{id}` | 輪詢進度與結果 |
| POST | `/api/analyses/{id}` | 重算：`{ options, rename, addElement }` |
| DELETE | `/api/analyses/{id}` | 刪除紀錄 |
| GET | `/api/analyses` | 列表 |
| POST | `/api/compare` | `{ beforeId, afterId }` 或 multipart 上傳修改版 |
| GET/POST | `/api/feedback` | 回饋 |

分析 JSON 含：`imageSize` `detectedElements` `textRegions` `areaRatios` `attentionRatios` `saliencyMap` `visualOrder` `compositionMetrics` `readabilityMetrics` `mobilePreviewMetrics` `issues` `recommendations` `confidence` `modelVersions`。

分數為當次像素與模型輸出計算，不是固定假分數。模型失敗時 `degraded[]` 會寫原因，不會假裝成功。

### 接入 Aios

以 HTTP 呼叫上述 API 即可。建議流程：

1. `GET /api/models/status` 確認引擎
2. `POST /api/analyze` 取得 `id`
3. 輪詢 `GET /api/analyses/{id}` 至 `status=done`
4. 把 `recommendations` 與 `scores` 寫回 Aios 任務
5. 使用者決策後 `POST /api/feedback`

不要把原圖送到日誌。`saveImage` 預設關閉，只留壓縮縮圖。

## 隱私

- 預設不永久保存原圖
- 驗證 MIME 與檔頭，上限 8MB
- 暫存檔分析後刪除
- 可刪除分析紀錄
- OCR 文字存在分析 JSON 中供使用者校正，不做額外個資日誌

## 已知限制

- 熱圖與視線是特徵融合推估，不是眼動儀
- 合成測試圖上的「臉」YuNet 可能偵測不到（這是模型限制，會走膚色／語意降級）
- 繁中 OCR 倚賴 Grok Vision；關閉 API key 時只剩文字區域框
- 第一版回饋只存資料庫，**尚未自我訓練完成**
- Vercel 部署若無 Python，會自動改用 JS 顯著性引擎

## 授權與測試圖

`engine/fixtures/` 與 `public/samples/` 為程式繪製的合成海報，不含私人照片。
