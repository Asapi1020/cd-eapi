# cd-eapi

Killing Floor 2 のゲームサーバーから送信された試合・プレイヤー記録を保存し、記録やプレイヤー情報を返す HTTP API です。Vercel の API Functions と MongoDB を使っています。

## 必要な環境変数

| 変数 | 用途 |
| --- | --- |
| `MONGO_DB_URI` | MongoDB 接続 URI |
| `DB_NAME` | 使用するデータベース名 |
| `STEAM_API_KEY` | Steam プレイヤー情報の取得 |
| `DISCORD_WEBHOOK_URL` | 条件に合う試合記録の通知先 |
| `NOTIFICATION_URL` | API エラー通知先 |
| `EAPI_ACCESS_TOKEN` | `POST /api/v2/records` の認証トークン |

ローカルでは `.env` に設定できます。.env ファイルは Git に追加しないでください。

## 開発

依存関係をインストールします。

```sh
pnpm install
```

利用可能なスクリプト:

```sh
pnpm lint      # Biome lint
pnpm format    # Biome で整形してファイルを書き換え
pnpm check     # Biome check --write（チェックと自動修正）
```

API は Vercel Functions の形式で `api/` 以下に定義されています。ローカルで HTTP サーバーを起動する場合は Vercel CLI の `vercel dev` を利用してください。

## API

### Records

| Method / path | 説明 | パラメータ |
| --- | --- | --- |
| `GET /api/records` | 旧形式の試合記録一覧 | `page`, `isVictory`, `steamID`, `isAll` |
| `POST /api/records` | 旧形式で試合記録を登録 | JSON body。`User-Agent` の先頭部分が `UE3-KF` と一致する必要があります |
| `GET /api/records/{recordID}` | 旧形式の試合記録 | `recordID` |
| `GET /api/v2/records` | 試合記録一覧とプレイヤー記録 | `page`, `isVictory` |
| `POST /api/v2/records` | 試合記録を登録 | JSON body。`eapi-access-token` ヘッダーが必要です |
| `GET /api/v2/records/{recordID}` | 試合記録とプレイヤー記録 | `recordID` |

### Users and game server

| Method / path | 説明 | パラメータ |
| --- | --- | --- |
| `GET /api/v2/users` | プレイヤーごとの記録数 | `offset`, `limit`, `year`。`year` は西暦4桁（例: `2025`） |
| `GET /api/v2/users/{steamID}/records` | プレイヤーの試合記録 | `steamID`, `page`, `isVictory` |
| `GET /api/v2/users/{steamID}/stats` | プレイヤーの記録統計 | `steamID` |
| `GET /api/players?id={steamID}` | Steam プレイヤー概要 | `id` は複数指定可能 |
| `GET /api/servers?ip={address}` | ゲームサーバー情報 | `ip` |
| `GET /api/status` | API の状態応答 | なし |

ページ指定の一覧は通常 `page=1` から始まります。`GET /api/v2/users` は `offset`（0 始まり）と `limit` を使い、`year` を省略すると全期間を対象にします。

## データ構成

MongoDB では `record` に旧形式の記録全体、`matchRecord` に試合単位の情報、`userRecord` にプレイヤー単位の記録を保存します。年による絞り込みには `matchRecord.timeStamp` を使います。MongoDB の検索インデックスは `src/infra/MongoDB.ts` で管理し、MongoClient 接続は `src/drivers/mongoClient.ts` で URI ごとに再利用します。
