/** Explain why retained debugging packages cannot enter either publication environment. */

/**
 * Name the qualification a publication requires for one release target.
 * @param {'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64'} target Supported Desktop target.
 * @returns {'signed' | 'notarized' | 'released'} Required packaging qualification.
 */
export function desktopExpectedQualification(target) {
  if (target === 'win-x64') return 'signed'
  if (target === 'linux-x64') return 'released'
  return 'notarized'
}

/**
 * Return rebuilding instructions for debugging packages.
 * @param {string} qualification Recorded package qualification.
 * @returns {string | undefined} Diagnostic, or undefined for a non-debugging qualification.
 */
export function desktopPublishQualificationError(qualification) {
  const remedy = qualification === 'unsigned'
    ? '该包未签名（unsigned）。请重新运行 Windows 或 Linux 打包并选择默认的签名发布模式。'
    : qualification === 'unnotarized'
      ? '该包跳过了公证（unnotarized）。请重新运行 macOS 打包，取消勾选“跳过公证”，完成公证和 stapling。'
      : undefined
  return remedy && `desktop publish: ${remedy}当前产物仅限内部调试，不能发布到 test 或 production，也不能用于自动更新。打包成功后使用新的 run ID / attempt 发布；重跑当前发布任务无效。`
}
