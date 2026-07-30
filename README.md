# 現場帖

ライブやイベントの申込、当落、入金、発券、期限、座席、費用、参加履歴、感想を端末内に残す、登録不要の日本語Webアプリです。

- 本番: <https://genba-cho.yhay81.com>
- 所有: yhay81 の個人プロジェクト
- ライセンス: MIT

## 境界

現場帖はイベント情報カタログ、SNS、チケット販売・保管サービスではありません。利用者が把握している予定を手入力するか、手元のICSから下書きにします。チケット画像、バーコード、本人確認情報は扱いません。

公演名、出演者、会場、日時、座席、費用、URL、メモ、感想はIndexedDBだけに保存され、サーバーへ送信されません。サーバーには許可した匿名イベント名だけを45日間保存します。ICS書出しには座席、費用、メモ、感想を含めません。

## 開発

Node.js 24 LTS と npm 11 を使います。

```powershell
npm install
npm run release:check
npm run check
npm test
npm run build
npm run dev
```

## 公開

```powershell
npx wrangler d1 migrations apply genba-cho --remote
npm run deploy
npm run indexnow
npm run metrics
```
