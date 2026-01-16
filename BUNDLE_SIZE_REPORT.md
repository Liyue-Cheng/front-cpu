# FrontCPU 核心库 - 打包体积报告

生成时间: 2025-10-24

## 📊 总体数据

| 类型 | 原始大小 | Gzip 压缩 | 压缩比 |
|------|----------|-----------|--------|
| JS 文件 | 94.98 KB | **27.86 KB** | 70.7% |
| 类型声明 (.d.ts) | 35.37 KB | 15.74 KB | 55.5% |
| Source Map (.map) | 95.98 KB | - | - |
| **总计** | **226.33 KB** | **43.60 KB** | **66.6%** |

## 🌐 网络传输大小

**实际网络传输大小 (仅 JS 文件): 27.86 KB**

> 这是用户在浏览器中加载库时实际需要下载的大小（启用 gzip 压缩）

## 📦 文件统计

- JS 文件数量: 23 个
- 类型声明文件数量: 23 个
- 总文件数量: 46 个 (不含 source map)

## 🏗️ 模块组成

核心库包含以下模块：

- **核心流水线** (Pipeline.ts)
- **流水线阶段** (IF, SCH, EX, RES, WB)
- **日志系统** (CPULogger, CPUConsole, CPUEventCollector, CPUDebugger)
- **指令集架构** (ISA 定义)
- **调度系统** (ResourceStrategyRegistry)
- **工具函数** (InstructionCancellation, request)

## 💡 优化建议

当前打包体积已经相当精简：
- ✅ 使用 TypeScript 编译而非打包工具，保持模块化
- ✅ 未包含外部依赖（vue 和 lucide-vue-next 是 peerDependencies）
- ✅ Gzip 压缩率达到 70.7%，说明代码可压缩性良好
- ✅ 网络传输仅 **~28KB**，对性能影响极小

## 📝 发布清单

`package.json` 中配置的发布文件：
```json
"files": [
  "dist",
  "src"
]
```

实际发布时包含：
- `dist/` - 编译后的 JS、类型声明和 source map
- `src/` - 源代码（供 source map 使用）

## 🎯 性能指标

| 指标 | 数值 | 评级 |
|------|------|------|
| 网络传输大小 | 27.86 KB | 🟢 优秀 |
| 文件数量 | 23 个 | 🟢 适中 |
| 压缩率 | 70.7% | 🟢 优秀 |
| 模块化程度 | ESM | 🟢 现代化 |

---

**结论**: FrontCPU 核心库体积小巧，网络传输仅需 **~28KB**，适合作为前端库使用。

