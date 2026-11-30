# TTDairy

日程、待办、作息和感想，一套网页代码（PWA）覆盖 Windows / iPhone / 安卓 / 鸿蒙4.2.0及以下。

当前是 **0.1 本地版**：数据存在浏览器的 IndexedDB 里，还没有登录和云同步。

## 运行

```powershell
npm install
npm run dev      # http://localhost:5180 ，同一 Wi-Fi 下手机可用电脑的局域网 IP 访问
npm run build    # 输出到 dist/
```

## 目录

```
src/
  db.ts              数据表（Dexie）、增删改、图片、备份导入导出
  lib/               日期、重复规则、睡眠统计、主题、同步、朋友、入门内容
  components/        图标、弹层、表单、待办行、作息按钮、各种编辑弹层
  pages/             今天 / 记录（日程·任务·作息）/ 感想 / 朋友 / 我的（从今天页头像进入）
```

每条记录都有 `id / createdAt / updatedAt / deleted`，删除是软删除，方便以后按“最后修改为准”同步到 Supabase。

## 发布

推送到 GitHub 的 `main` 分支后，`.github/workflows/deploy.yml` 会自动打包并发布到 GitHub Pages（仓库 Settings → Pages → Source 选 **GitHub Actions**）。

## 云端（Supabase）

地址和 publishable key 写在 `.env`（这两个值本来就是公开的，会打包进网页，所以提交到仓库里）：

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_KEY=sb_publishable_xxxx
```

不填就是纯本地模式。新建 Supabase 项目后要做两件事：

1. **SQL Editor** 里运行 `supabase/schema.sql`（建表、行级权限、图片存储桶，可重复运行）。
2. **Authentication → Emails → Templates**，把 *Confirm signup* 和 *Magic Link* 两个模板的正文换成带 `{{ .Token }}` 的验证码邮件，否则邮件里只有链接没有验证码。

Supabase 自带的邮件服务只发给项目成员的邮箱、而且每小时只能发几封。给朋友用之前，要在 **Authentication → Emails → SMTP Settings** 里配自己的发件邮箱（比如 QQ 邮箱：smtp.qq.com，端口 465，密码填 QQ 邮箱设置里生成的授权码）。

同步规则：本地先写，`dirty=1` 的记录在联网时上传；按服务器写入时间增量拉取；同一条记录以 `updated_at` 更大的为准（服务器触发器会拒绝旧版本覆盖新版本）。第一次登录时如果本机已有数据，会问合并还是丢弃；退出登录会清空本机数据。

## 安卓 / 鸿蒙安装包

```powershell
npm run apk      # 输出 release/TTDairy-<版本>.apk
```

- 用 Capacitor 7 把 `dist` 装进安卓工程（`android/`），需要 JDK 21（`D:\AndroidDev\jdk21`）和 Android SDK 35（`D:\AndroidDev\sdk`）。
- 签名：`android/keystore.properties`（不提交）指向 `D:\AndroidDev\keys\ttdairy-release.jks`，那个文件夹里也有一份配置备份。**签名文件丢了就没法覆盖安装更新。**
- 出新版前把 `android/app/build.gradle` 里的 `versionCode` 加 1、`versionName` 改掉。
- 安装包里多的功能：设了提醒的日程和待办会发系统通知（未来 14 天，最多 60 个），状态栏跟随深浅色。网页版不发通知。
