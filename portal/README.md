# ICナビ 映像制作ダッシュボード（本番サーバー版・PHP）

お試し版（handoff/demo）と同じ画面を、御社のレンタルサーバー（PHP＋MySQL）で動かす版です。
病院ごとに「絵コンテを作る → 病院に公開 → 病院の赤入れ → 修正版 → 完成 → 動画の確認」までを1つの画面で行います。

- 御社のスタッフ用：`/admin/`（メールアドレスとパスワードでログイン）
- 病院の方用：病院ごとのURL（`c.php?k=…`）＋暗証番号（6けた）

## 必要なもの
- PHP 8.1 以上（pdo_mysql・mbstring・zip・curl）
- MySQL 5.7 以上 または MariaDB 10.3 以上
- Claude API のキー（ナビ子様・ナビ子を使う場合。下の「ナビ子の設定」）

## 設置の手順
エックスサーバーの場合の詳しい手順は `docs/setup_xserver.html`。
1. `sh make_zip.sh` で `dist/set/`（`icnavi-portal.zip` と `unzip.php`）を作り、2つを公開フォルダに上げます（vendor 込みなので composer は不要）。
2. サーバーの管理画面で MySQL のデータベースとユーザーを作ります（utf8mb4）。
3. `https://（ドメイン）/unzip.php` を開いて展開 → `icnavi/install.php` の画面でデータベースなどを入れると `config.php` ができます（書き込めないときは config.php をダウンロードして手で上げる）。
4. 最初のスタッフのアカウントを作り、**`install.php` を削除**します。
5. `/icnavi/admin/` にログインし、「＋ 病院を登録」。登録した直後の「病院の設定」に、その病院のURLと暗証番号が出ます。

## ナビ子の設定（Claude API）
- Claude Console（https://console.anthropic.com/）の「API Keys」でキーを作り、ダッシュボードの「スタッフ・設定」に貼り付けて「つながるか試す」。キーは保存フォルダ（公開フォルダの外）の `ai_key.php` に置き、画面やメールには出しません（`config.php` の `ANTHROPIC_API_KEY` に書いた場合はそちらが優先）。
- モデルは `AI_MODEL`（初期値 `claude-opus-5-5`）。絵コンテ作成など重い処理は考える深さを上げ（effort high）、ふだんの相談は標準（medium）で使います。
- 安全のための判定で返事が断られたときは、自動で別のモデルが引き継ぐ設定（server-side fallback）を入れてあります。
- 病院の方の「ナビ子に相談」は、1病院あたり1日 `AI_CLIENT_DAILY_LIMIT` 回（初期値60回）まで。道具（絵コンテの書き換え）は使えません。
- 使った量は DB の `ai_log` テーブルに残ります（日時・スタッフ／病院・入力と出力のトークン数）。料金の目安は Console の「Usage」で確認できます。
- キーが空のときは、AIを使う機能だけが止まります（ほかの機能は使えます）。

## 安全のための作り
- 病院の暗証番号は暗号化して保存（作った直後の画面でだけ表示）。5回まちがえると15分開けません。スタッフのログインも8回で一時ロック。
- URLを作り直す／暗証番号を作り直すボタン（病院の設定）。
- 画面からの書き込みはすべて CSRF（なりすまし送信）対策つき。ファイルは `file.php` を通し、その病院の人とスタッフにだけ見せます。
- `.htaccess` で config.php・inc・vendor・storage を外から開けないようにしています（Apache の場合）。nginx のサーバーでは同じ設定を別に入れてください。

## アップロードの上限
- 動画は4MBずつ分けて送るので、サーバーの上限が小さくても大きな動画を送れます。
- 参考資料（1ファイル20MBまで）とナビ子様に渡す資料（30MBまで）のため、`post_max_size` は40MB以上にしてください。
  `.htaccess`（mod_php のサーバー）と `.user.ini`（エックスサーバーなど）に設定を入れてあります。効かないときはサーバーの管理画面の「php.ini設定」で変えます。

## ファイルの構成（開発用）
- `api.php` 病院・絵コンテ・赤入れ・メッセージ・動画の操作 ／ `tool.php` 絵コンテ作成ツールのデータ ／ `ai.php` Claude API への中継 ／ `file.php` ファイルの配信
- `assets/app.js` 画面（お試し版の app_demo.js をもとに本番用に変更）／ `assets/bridge.js` 作成ツールとサーバーをつなぐ部分
- `assets/tool.js`・`assets/app.css`・`assets/template.js` は `python3 build_assets.py` で handoff/ から作ります（直接直さない）。
- テストは、ローカルの PHP 内蔵サーバー＋MariaDB＋疑似の Claude API（`ANTHROPIC_BASE_URL` で差し替え）で、病院登録から動画のコメントまでを通しで確認しました。
