# 議事ひろい

ことば、発言者、院、期間から国会の発言を拾い、短い該当箇所から公式会議録へ進む日本語Webサービスです。

- 公開先: <https://giji-hiroi.yhay81.com>
- 出典: 国立国会図書館「国会会議録検索システム」発言単位API
- 構成: Cloudflare Workers / Durable Objects / Hono JSX / Vite+ / D1
- 利用者登録: なし。発言ふせんはブラウザ内だけに保存

## 開発

```powershell
npm install
npx wrangler d1 migrations apply giji-hiroi --local
npm run dev
```

品質確認は `npm run release:check`、`npm run check`、`npm test`、`npm run build` の順です。

## 境界

検索結果には最新20件の短い該当箇所だけを表示し、全文は保存・再配布しません。文脈、表記、引用条件は公式固定URLと原会議録で確認します。議事ひろいは個人運営の非公式サービスで、国立国会図書館、衆議院、参議院による提供・監修・推奨を受けていません。

コードは MIT License です。会議録の権利とAPI条件は [SOURCE.md](SOURCE.md) を参照してください。
