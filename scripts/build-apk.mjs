// 打包安卓 / 鸿蒙安装包：npm run apk
// 依次：打包网页 → 同步进安卓工程 → Gradle 签名打包 → 复制到 release/TTDairy.apk
import { execSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'

const JAVA_HOME = process.env.TTD_JAVA_HOME ?? 'D:/AndroidDev/jdk21'
const GRADLE_USER_HOME = process.env.TTD_GRADLE_HOME ?? 'D:/AndroidDev/gradle-home'

if (!existsSync('android/keystore.properties')) {
  console.error('缺少 android/keystore.properties（签名配置）。备份在 D:/AndroidDev/keys/ttdairy-keystore.properties，复制过来再打包。')
  process.exit(1)
}

const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts })

run('npm run build')
run('npx cap sync android')
run(process.platform === 'win32' ? '.\\gradlew.bat assembleRelease --console=plain -q' : './gradlew assembleRelease --console=plain -q', {
  cwd: 'android',
  env: { ...process.env, JAVA_HOME, GRADLE_USER_HOME },
})

const version = readFileSync('android/app/build.gradle', 'utf8').match(/versionName "([^"]+)"/)?.[1] ?? 'dev'
mkdirSync('release', { recursive: true })
const out = `release/TTDairy-${version}.apk`
copyFileSync('android/app/build/outputs/apk/release/app-release.apk', out)
console.log(`\n打包完成：${out}`)
