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
1. `dist/icnavi-portal.zip` を展開し、`icnavi` フォルダをサーバーの公開フォルダにアップロードします（例：`public_html/icnavi/`）。
   ZIPは `sh make_zip.sh` で作れます（中に必要な部品（vendor）も入っています。サーバーで composer を使う必要はありません）。
2. サーバーの管理画面で MySQL のデータベースとユーザーを作ります（文字コードは utf8mb4）。
3. `config.sample.php` をコピーして `config.php` という名前にし、データベース・URL・メールの送信元・APIキーを書き換えます。
   - `STORAGE_DIR`（ファイルの保存場所）は、できれば公開フォルダの外にします（例：`/home/ユーザー名/icnavi_storage`）。
4. ブラウザで `https://（設置したURL）/install.php` を開き、最初のスタッフのアカウントを作ります。
   画面に出る確認（保存フォルダ・APIキー・PHPのバージョン・アップロードの上限）がすべてOKか見てください。
5. **終わったら `install.php` をサーバーから削除**します。
6. `/admin/` にログインし、「＋ 病院を登録」から病院を登録します。登録した直後の「病院の設定」に、その病院のURLと暗証番号が出ます。

## ナビ子の設定（Claude API）
- Claude Console（https://console.anthropic.com/）にログインし、「API Keys」でキーを作って `config.php` の `ANTHROPIC_API_KEY` に入れます。キーはサーバーの config.php にだけ置き、画面やメールには出しません。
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
