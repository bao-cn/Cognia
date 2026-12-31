# Cognia Beta 0.1.0 首次公开测试

[GitHub Actions 工作流](../.github/workflows/desktop-release.yml)仅支持手动触发。推送分支或标签不会构建。

1. 确保新版工作流已进入仓库默认分支。在 GitHub 的 Actions 页选择 **Cognia Beta 0.1.0 → Run workflow**，选择含完整代码的分支。
2. `api_url` 可留空，默认 `http://localhost:8080/api/v1`。公网版填写完整 HTTPS API 前缀，例如 `https://example.org/api/v1`。仅填写站点根地址会追加 `/api/v1`。该地址会写入桌面包及发布说明，请勿填写密码或令牌。移动端从二维码读取地址。
3. 首次演练可关闭 `publish`，在 Actions 运行记录下载各平台构建产物。打开时，所有任务成功后才创建标题为 **Beta 0.1.0**、标签为 `v0.1.0-beta.1` 的 GitHub Pre-release，附带 SHA256SUMS.txt。发布任务需要仓库授予工作流 `contents: write` 权限。
4. 同一版本只发布一次。已有同名发布时，工作流不会覆盖。更新测试版本时同步调整工作流的版本、标题和标签、桌面 package.json、后端 pom.xml 与 Flutter 版本信息。

| 平台 | 架构 | 产物 |
| --- | --- | --- |
| Windows | x64、arm64 | NSIS EXE |
| macOS | Intel、Apple Silicon | DMG、ZIP |
| Linux | x64、arm64 | AppImage、DEB、RPM |
| Android | armeabi-v7a、arm64-v8a、x86_64 | 每架构一个 APK |
| iOS | arm64 真机 | 未签名 IPA，需要自行签名 |
| 服务端 | Java 21 | 可运行 JAR |

桌面包暂未签名或公证。iOS 包带有 `unsigned` 标记，不能直接安装。用自己的 Apple 开发者团队在 Xcode 打开 `cognia-mobile/ios/Runner.xcworkspace`，配置 Bundle Identifier、签名和钥匙串权限，使用 Archive 导出对应的设备或分发包。

要让 Android 用户后续覆盖升级，请在首次发布前设置以下 GitHub Actions Secrets。缺少密钥库时会使用临时测试签名，在文件名中标记 `testkey`。使用不同签名重新安装时需要卸载旧版本，重新配对。

| Secret | 用途 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 编码的密钥库文件 |
| `ANDROID_STORE_PASSWORD` | 密钥库密码 |
| `ANDROID_KEY_ALIAS` | 签名密钥别名 |
| `ANDROID_KEY_PASSWORD` | 签名密钥密码 |

后端仍需按[部署说明](../README.zh-CN.md)配置数据库、Redis、对象存储及站点密钥。[手机接入说明](../cognia-mobile/README.md)包含局域网监听范围和公网反向代理要求。
