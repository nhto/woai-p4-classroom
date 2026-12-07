# 孝心承諾卡課堂收集箱

Cloudflare Worker + KV，讓學生在 iPad 上傳「孝心承諾卡」，老師在電腦即時查看。

- 生產網址：https://xiaoxin-promise-cards.tommyto-bots.workers.dev
- KV namespace：`xiaoxin-promise-cards`（id `5d8da3c79d964ac8a7fe4c93f3a7b61f`），binding `CARDS`
- 課堂資料約 60 天後自動過期
- 預設課堂編號：`XIAOXIN`（保留編號，GET/POST 會自動建立房間，無需先 `POST /rooms`）

## API

- `POST /rooms` → `{ ok, code, hostToken }`
- `GET /rooms/:code` → `{ ok, code, cards, count }`（`XIAOXIN` 若不存在會自動建立）
- `POST /rooms/:code/cards` body `{ name, deeds, wish, date, illus, gender, ts }`（`illus` 可以是 `https://` 網址，或內建畫面編號例如 `scene:heart` / `scene:xghotwater`；`gender` 可選 `boy`/`girl`；不接受 `data:` 圖片檔）
- `POST /rooms/:code/claim`（僅預設課堂，老師電腦首次綁定後可清空／匯入）
- `POST /rooms/:code/import`（老師，`Authorization: Bearer <hostToken>`）
- `POST /rooms/:code/cards/delete`（用卡片 `id`，或 `ts` + `name`。預設課堂 `XIAOXIN` 可由老師電腦直接刪除，無需先綁定；其他課堂需要 host token）
- `POST /rooms/:code/clear`（預設課堂 `XIAOXIN` 同樣可由老師電腦直接清空；其他課堂需要 host token）

CORS 只允許 `https://nhto.github.io`。沒有公開的課堂列表。

## 部署

```bash
npx wrangler deploy
```
