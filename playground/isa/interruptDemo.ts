/**
 * 中断系统演示 ISA
 *
 * demo.appendDoc 是真实的本机写入：execute 打 dev server 的端点往磁盘上的
 * playground/fs-demo/demo.txt 追加一行。写盘 → chokidar 检测到 → 推回浏览器 →
 * raise 中断，完整数据链路全是真的。
 *
 * 去重是 ISR 内的业务逻辑（见 InterruptDemo.vue）：本机写入先更新本机状态，
 * 回声事件到达时比对"盘上内容 vs 本机状态"——确定性判据，零启发式、零竞争。
 * 绕过流水线的直接写入不更新本机状态，比对不一致即被当作真正的外部修改处理。
 */
export const InterruptDemoISA = {
  "demo.appendDoc": {
    meta: {
      description: "通过指令往本地文件追加一行（本机修改）",
      category: "debug" as const,
      resourceIdentifier: () => ["doc:demo.txt"],
      priority: 5,
      timeout: 5000,
      schedulingStrategy: "serial" as const, // 同一文件的写入串行
    },
    execute: async (payload: { text: string }) => {
      const response = await fetch("/__fs-demo/append", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: payload.text }),
      });
      if (!response.ok) throw new Error(`写入失败: ${response.status}`);
      return { text: payload.text, writtenAt: Date.now() };
    },
  },
};
