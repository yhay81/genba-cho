# セキュリティ

脆弱性は公開Issueへ詳細を書かず、GitHubのPrivate vulnerability reportingから報告してください。

- クライアント側の内容はIndexedDBに保存し、APIへ送りません。
- APIは固定された匿名イベント名だけを、正確なJSON形状・同一Origin・UUIDヘッダーで受理します。
- ICSは2MB、編集用ファイルは8MB、記録は500件までです。
- `.genbacho` はトップレベルと各記録のキー、型、UUID、日時、URL、件数、ID重複を検証し、確認後に全置換します。
- CSP、Permissions-Policy、HSTS、同一Originポリシーを設定します。

対応バージョンは本番公開中の最新版です。
