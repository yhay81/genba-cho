# Metrics

D1には許可した操作名、ランダムなセッションID、日付、作成時刻、QA区分だけを45日保存します。予定内容、日時、会場、座席、費用、URL、メモ、感想、IPアドレス、User-Agent、ファイル名は保存しません。

## ファネル

- `visited`
- `event_created`, `event_updated`
- `status_advanced`, `event_attended`
- `reflection_added`
- `calendar_imported`, `calendar_exported`
- `project_exported`, `project_imported`
- `returned`

## 深さ

- `five_event_users`: 5件以上作成
- `three_update_users`: 状態更新または参加済みが3回以上
- `three_day_managers`: 意味ある更新が3日以上
- `managers_spanning_7d`: 意味ある更新の期間が7日以上

`is_qa = 1` は集計から除外します。訪問だけでは実利用者と判断しません。
