# 客户网页版预览实现计划

**目标：** 交付手机和桌面均可操作的客户下单网页，演示打印计价、寝室地址、外卖加急、快递待审核、体验登录与模拟付款。

**架构：** 保持现有 HTML/CSS/JS 习惯，在 dispatch/admin 下新增独立 customer.html 和 customer/ 资源。计价纯函数以 CommonJS/浏览器通用模块共享；独立静态预览服务仅绑定本机，不启动派单后台，不读取业务数据。当前会话内顺序实现，避免修改正在使用的后台文件。

**技术栈：** Node.js 标准库、原生 HTML/CSS/JavaScript、SVG 图标，Node 内置 assert 计价测试，浏览器交互验证。

## 视觉系统

数据库检索命中 Minimalism & Swiss Style，可采用清晰网格与高对比。检索中的企业落地页结构、花店配色及拉丁字体组合与本产品不匹配，不直接套用。按校园下单场景调整为：纸白 #FFFFFF、背景 #F4F6F6、深绿文字 #233B36、品牌绿 #18705E、浅绿 #EAF3EE、橙色 #F5823D；使用系统中文无衬线字体，金额使用清楚的等宽数字。桌面左侧导航、中间下单、右侧账单；手机使用单列与底部导航。主视觉使用纸张与打印机的本地 SVG 插画，无外部图片或字体依赖。

## 文件与任务

- [x] 新增 dispatch/server/test/customer-pricing.test.js：先验证 3 页双面=120 分、39 页=1242 分、20/50 张优惠门槛、多文件/多份独立尾页、无效输入、外卖普通=200/加急=300 分。运行 `node dispatch/server/test/customer-pricing.test.js`，先看到模块缺失，再实现并确认通过。
- [x] 新增 dispatch/admin/customer/pricing.js：导出 `quotePrint(items)`、`quoteErrand(urgent)`、`formatMoney(cents)`；返回纸张数、单双面数、优惠档位和整数分金额，拒绝无效页数和份数。
- [x] 新增 dispatch/admin/customer.html、customer/style.css、customer/app.js：三类下单、年级联动楼栋、寝室联系人、文件选择和示例、按文件单双面/份数、报价明细、价目表、备注、必填校验、登录弹窗、模拟支付、我的订单和个人页。未核页及快递报价不得出现零元付款；本地订单状态区分待人工核价、待模拟付款、模拟付款完成。
- [x] 新增 scripts/preview-customer.js：固定静态资源映射与路径边界，绑定 127.0.0.1:8920，根路径指向 customer.html，GET/HEAD 可用，无业务 API。
- [x] 更新 package.json，增加 `preview:customer` 和 `test:customer` 脚本；新增 dispatch/customer-preview.md，记录地址、范围与正式小程序登录支付边界。
- [x] 验证 `node --check`、计价测试及现有主项目测试；用浏览器核对普通与加急价格、奇数打印、地址切换、上传待人工、模拟登录与支付、订单刷新保留；375/768/1440 宽度无溢出，键盘和减少动画可用。打开预览，提供入口与截图。
