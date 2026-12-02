# 孝心承諾卡課堂收集箱

Cloudflare Worker + KV，讓學生在 iPad 上傳「孝心承諾卡」，老師在電腦即時查看。

- 生產網址：https://xiaoxin-promise-cards.tommyto-bots.workers.dev
- KV namespace：`xiaoxin-promise-cards`（id `5d8da3c79d964ac8a7fe4c93f3a7b61f`），binding `CARDS`
- 課堂資料約 60 天後自動過期

## API

- `POST /rooms` → `{ ok, code, hostToken }`
- `GET /rooms/:code` → `{ ok, code, cards, count }`
- `POST /rooms/:code/cards` body `{ name, deeds, wish, date, illus, ts }`
- `POST /rooms/:code/import`（老師，`Authorization: Bearer <hostToken>`）
- `POST /rooms/:code/clear`（老師，同樣需要 host token）

CORS 只允許 `https://nhto.github.io`。沒有公開的課堂列表。

## 部署

```bash
npx wrangler deploy
```
