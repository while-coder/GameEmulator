const test = require("node:test");
const assert = require("node:assert/strict");
const { pickApkAsset } = require("./manifest-update.cjs");

const phone = { name: "GameEmulator_0.1.3_android.apk", state: "uploaded", size: 123 };
const tv = { ...phone, name: "GameEmulator_0.1.3_android-tv.apk" };

test("只选择当前版本手机版，不受 TV 包上传顺序影响", () => {
  for (const assets of [[tv, phone], [phone, tv], [phone]]) {
    assert.equal(pickApkAsset(assets, "0.1.3"), phone.name);
  }
});

test("手机包缺失、版本不符或未上传完成时终止发布", () => {
  for (const assets of [
    [],
    [tv],
    [tv, { ...phone, name: "GameEmulator_0.1.2_android.apk" }],
    [tv, { ...phone, state: "starter" }],
    [tv, { ...phone, size: 0 }],
  ]) {
    assert.throws(() => pickApkAsset(assets, "0.1.3"), /手机版安装包/);
  }
});
