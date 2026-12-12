/* BlockSeen site: EN/VI language and light/dark theme. Choices are remembered per browser (localStorage, best effort). */
(function () {
  var root = document.documentElement;
  var VI = {
 "i0": "Tính năng",
 "i1": "Cách hoạt động",
 "i2": "Nền tảng hỗ trợ",
 "i3": "Quyền riêng tư",
 "i4": "Cài đặt",
 "i5": "Lướt &amp; đọc tin nhắn mà không gửi &ldquo;Đã xem.&rdquo;",
 "i6": "BlockSeen chặn xác nhận đã đọc, lượt xem Story/Reels/trang cá nhân, trạng thái đang gõ và trạng thái Online trên <code>messenger.com</code>, <code>facebook.com</code> bản desktop, <code>instagram.com</code> và <code>tiktok.com</code> &mdash; xử lý 100% cục bộ trong khi nhắn tin, lịch sử mã hóa và phát video vẫn nguyên bản.",
 "i7": "Thêm vào Chrome",
 "i8": "Xem trên GitHub",
 "i9": "Đã có mặt trên Chrome Web Store, hoặc <a href=\"#install\">tự build từ mã nguồn</a>.",
 "i10": "<strong>0</strong> máy chủ bên ngoài",
 "i11": "<strong>0</strong> thư viện npm",
 "i12": "Giấy phép <strong>MIT</strong>",
 "i13": "Popup trên thanh công cụ (tách riêng FB · IG · TikTok · EN/VI · Sáng/Tối)",
 "d0": "Đang bảo vệ (đã xác minh)",
 "d1": "Các lớp bảo vệ quyền riêng tư đã được kích hoạt trên Messenger.com (E2EE).",
 "d11": "Chẩn đoán cục bộ (đã ẩn danh)",
 "d12": "Đã chặn 4 tín hiệu",
 "i14": "Thiết kế cẩn trọng cho quyền riêng tư nhắn tin",
 "i15": "Không tinh chỉnh mạng xã hội rườm rà, không can thiệp thô bạo làm hỏng chat mã hóa, và không theo dõi ngầm.",
 "i16": "Hỗ trợ chat thường và E2EE (MAW)",
 "i17": "Bao phủ cả chat Messenger thường (<code>/t/*</code>) lẫn chat mã hóa đầu cuối (<code>/e2ee/t/*</code>), kể cả iframe <code>maw_proxy_page</code> khác origin của Meta.",
 "i18": "Chặn trước khi vào hàng đợi",
 "i19": "Chặn <code>ThreadMarkRead</code> (Task <code>21</code>) <em>trước khi</em> nó vào hàng đợi IndexedDB của Meta, nên khi bạn tắt bảo vệ sau này cũng không có đống xác nhận đã xem cũ nào bị gửi ào ra.",
 "i20": "Giữ nguyên nhắn tin và media",
 "i21": "Gửi tin nhắn thông thường (<code>Sending &rarr; Sent</code>), reaction, xác nhận đã nhận, trạng thái đang gõ, cuộn, tải lịch sử và phát video đều hoạt động nguyên bản.",
 "i22": "Chặn focus độc lập",
 "i23": "Bật/tắt riêng với công tắc chính. Báo <code>document.hasFocus() === false</code> trên các chat đang mở, nhưng vẫn giữ <code>visibilityState === &quot;visible&quot;</code> và focus của ô soạn tin.",
 "i24": "Giữ chấm xanh chưa đọc (tùy chọn)",
 "i25": "Chỉ báo chưa đọc trên máy bạn và xác nhận đã xem mà người gửi thấy là hai thứ độc lập. Chỉ bật <em>Giữ chấm xanh chưa đọc</em> nếu bạn muốn giữ cả chấm xanh trên máy mình.",
 "i26": "Không telemetry, mã đọc được",
 "i27": "Build xác định, không cần gói npm, ra JavaScript dễ đọc, không nén. Không analytics, không cấu hình từ xa, không <code>eval()</code> và không đọc cookie.",
 "i28": "Cách hoạt động: bốn lớp, hoàn toàn trên máy bạn",
 "i29": "Các hook gắn đồng bộ tại <code>document_start</code> với danh sách module chính xác, không bao giờ dùng bộ khớp chuỗi con rộng.",
 "i30": "Lớp chặn module trước hàng đợi (<code>window.__d</code>)",
 "i31": "Bảo vệ đúng các module gửi xác nhận đã đọc và chặn <code>LSIssueNewTask</code> Task <code>[0, 21]</code> trong các hàm xử lý mark-read lạc quan, đồng thời resolve các promise giao dịch gốc để việc gửi tin không bị treo.",
 "i32": "Cầu nối MAW cho <code>Worker</code> &amp; <code>MessagePort</code>",
 "i33": "Lọc các lệnh đã-đọc E2EE đi qua ranh giới worker và port mà không chiếm quyền URL script của worker, giữ nguyên danh sách <code>Transferable</code>, xác nhận đã nhận và đồng bộ lịch sử mã hóa.",
 "i34": "Bộ lọc gói hỗn hợp MQTT &amp; HTTP",
 "i35": "Lớp dự phòng ở tầng truyền tải qua <code>WebSocket</code>, <code>fetch</code>, <code>XMLHttpRequest</code> và <code>sendBeacon</code>. Bỏ các lần ghi thuần xác nhận đã đọc và gỡ Task 21 khỏi gói hỗn hợp, đóng khung lại varint MQTT hợp lệ.",
 "i36": "Chặn focus cửa sổ",
 "i37": "Giả trạng thái không focus trên các route hội thoại, chỉ chặn sự kiện focus của window/document, để nguyên <code>focusin</code> ở cấp phần tử trên ô soạn tin cho việc gõ và IME mượt mà.",
 "i38": "Nền tảng hỗ trợ",
 "i39": "BlockSeen không xin quyền truy cập mọi website (<code>&lt;all_urls&gt;</code>) và báo rõ các tab không được hỗ trợ trong popup.",
 "i40": "Nền tảng",
 "i41": "Mức hỗ trợ",
 "i42": "Ghi chú",
 "i43": "Chính &middot; Đã xác minh",
 "i44": "Bao phủ hội thoại web thường (<code>/t/*</code>) và E2EE (<code>/e2ee/t/*</code>) với cả bốn lớp hoạt động.",
 "i45": "Khung con E2EE &middot; Đã xác minh",
 "i46": "Chrome yêu cầu pattern rộng hơn <code>www.fbsbx.com/*</code> ở đây, nên content script thoát ngay và không cài hook nào ở mọi đường dẫn trừ <code>/maw_proxy_page</code>.",
 "i47": "Phụ &middot; Đã xác minh",
 "i48": "Bao phủ <code>/messages/*</code> và các mini-chat Messenger trên bảng tin. Các route không phải nhắn tin (vd. <code>/watch</code>) giữ focus nguyên bản.",
 "i49": "Tin nhắn chờ (<code>/requests</code>)",
 "i50": "Bỏ qua, để nguyên",
 "i51": "Cố ý không can thiệp để tin nhắn chờ và tin bị lọc tải ổn định.",
 "i52": "<code>m.facebook.com</code>, WhatsApp Web, ứng dụng di động",
 "i53": "Không hỗ trợ",
 "i54": "Được ghi rõ là <em>Unsupported</em> trong popup trên thanh công cụ.",
 "r0": "Đã hỗ trợ",
 "r0v": "Đã hỗ trợ &middot; Đã xác minh",
 "r1": "Hỗ trợ ẩn Đã xem DM, xem Story, Tin nổi bật &amp; Reels ẩn danh, ẩn đang gõ và trạng thái Online qua lớp chặn mạng &amp; worker.",
 "r1t": "Hỗ trợ ẩn Đã xem DM (Frontier WebSocket &amp; HTTP dự phòng), xem Story &amp; trang cá nhân ẩn danh, ẩn đang gõ và trạng thái Online trên TikTok Web.",
 "r2": "Mới trong v0.2.0",
 "r3": "Các lớp bảo vệ quyền riêng tư độc lập cho Facebook, Messenger, Instagram và TikTok — bật/tắt ngay không cần tải lại trang.",
 "r4": "Facebook &amp; Messenger",
 "r5": "Ẩn Đã xem (chat thường &amp; E2EE), xem Story &amp; Reels Facebook ẩn danh, ẩn trạng thái đang gõ và ẩn trạng thái Online.",
 "r6": "Instagram",
 "r7": "Đọc tin nhắn DM không báo Đã xem, xem Story, Tin nổi bật &amp; Reels ẩn danh, ẩn trạng thái đang gõ và Online.",
 "r8": "TikTok",
 "r9": "Đọc tin nhắn DM ẩn danh, xem Story &amp; trang cá nhân không lưu lịch sử lượt xem, ẩn đang gõ và trạng thái Online.",
 "r10": "Cài đặt độc lập từng nền tảng",
 "r11": "Tách riêng tab Facebook, Instagram và TikTok với các công tắc độc lập, tự động chọn đúng trang đang mở &mdash; 100% xử lý cục bộ.",
 "i55": "Tải lại một lần sau khi cài",
 "i56": "Các tab mở trước khi bạn cài BlockSeen sẽ hiện <code>RLD</code> và cần làm mới một lần để hook <code>document_start</code> gắn vào trước khi app khởi động.",
 "i57": "Đóng chat chưa đọc trước khi tắt",
 "i58": "Các chat đã đóng vẫn giữ trạng thái chưa xem, nhưng một chat chưa đọc đang mở có thể bị đánh dấu Đã xem ngay nếu bạn tắt <em>Hide Seen</em> khi đang xem nó.",
 "i59": "Trả lời có thể ngầm báo Đã xem",
 "i60": "Gửi trả lời hoặc reaction trong một cuộc trò chuyện vẫn có thể khiến máy chủ Messenger hoặc ứng dụng của người nhận hiển thị các tin trước đó là Đã xem.",
 "i61": "Quyền riêng tư ngay từ thiết kế",
 "i62": "BlockSeen không thu thập dữ liệu người dùng và không gửi bất kỳ request mạng nào ra ngoài. Mọi cài đặt nằm trong bộ nhớ cục bộ của Chrome, còn dữ liệu chẩn đoán tùy chọn trong popup được ẩn thông tin nhạy cảm trong bộ nhớ và tự xóa khi bạn đóng trình duyệt.",
 "i63": "Đọc chính sách quyền riêng tư",
 "i64": "Cài đặt",
 "i65": "Yêu cầu Google Chrome 119 trở lên.",
 "i66": "Build và nạp bản unpacked <span class=\"badge chip--muted\">Từ mã nguồn</span>",
 "i67": "Cần Node.js <code>&gt;= 20</code> và <code>zip</code>. Không cần <code>npm install</code>.",
 "i68": "Mở <code>chrome://extensions</code> và bật <strong>Developer mode</strong>.",
 "i69": "Nhấn <strong>Load unpacked</strong> rồi chọn thư mục <code>dist/</code> vừa tạo.",
 "i70": "Làm mới các tab Messenger đang mở một lần.",
 "i71": "Chrome Web Store <span class=\"badge chip--ok\">Khuyên dùng</span>",
 "i72": "Cài trực tiếp bản Manifest V3 đã ký từ Chrome Web Store với tên <strong>BlockSeen &mdash; Hide Seen for Messenger</strong>.",
 "i80": "Mở trên Chrome Web Store",
 "i73": "Nhấn <strong>Thêm vào Chrome</strong> trên trang Chrome Web Store.",
 "i74": "Tải lại một lần các tab <code>messenger.com</code> hoặc <code>facebook.com</code> đang mở.",
 "i75": "Nhấn biểu tượng trên thanh công cụ để thấy trạng thái <code>ON</code> và bật/tắt các công tắc ngay, không cần tải lại.",
 "i76": "Chính sách quyền riêng tư",
 "i77": "Cài đặt",
 "i78": "Giấy phép MIT",
 "i79": "BlockSeen là tiện ích độc lập, không liên kết với, không được bảo trợ hay xác nhận bởi Meta Platforms, Inc. &ldquo;Messenger&rdquo; và &ldquo;Facebook&rdquo; là nhãn hiệu của Meta Platforms, Inc. Câu hỏi hỗ trợ có thể gửi qua trang hỗ trợ trên Chrome Web Store hoặc repository GitHub của dự án.",
 "p0": "Trang sản phẩm",
 "p1": "Quyền riêng tư",
 "p2": "Cài đặt",
 "p3": "Chính sách quyền riêng tư",
 "p4": "<strong>Tiện ích:</strong> BlockSeen &mdash; Hide Seen for Messenger",
 "p5": "<strong>Ngày hiệu lực:</strong> 2026-12-07",
 "p6": "<strong>Lưu ý:</strong> BlockSeen là tiện ích độc lập, không liên kết với, không được bảo trợ hay xác nhận bởi Meta Platforms, Inc. &ldquo;Messenger&rdquo; và &ldquo;Facebook&rdquo; là nhãn hiệu của Meta Platforms, Inc.",
 "p7": "Tóm tắt",
 "p8": "BlockSeen <strong>không</strong> thu thập, lưu trữ từ xa, truyền đi, bán hay chia sẻ bất kỳ dữ liệu cá nhân, nội dung tin nhắn, danh bạ, định danh tài khoản hay cuộc trò chuyện, cookie hoặc lịch sử duyệt web nào. Mọi xử lý diễn ra hoàn toàn cục bộ trong trình duyệt của bạn.",
 "p9": "1. Thu thập dữ liệu &amp; truyền ra ngoài",
 "p10": "<strong>Không thu thập dữ liệu:</strong> BlockSeen không bao giờ thu thập hay xuất dữ liệu người dùng.",
 "p11": "<strong>Không lưu lượng mạng ra ngoài:</strong> Tiện ích không gửi request tới máy chủ của nhà phát triển hay bên thứ ba.",
 "p12": "<strong>Không analytics, telemetry hay mã từ xa:</strong> BlockSeen không chứa script theo dõi, SDK bên thứ ba, thư viện quảng cáo hay mã lưu trữ từ xa. Toàn bộ mã nằm trong gói cài đặt.",
 "p13": "2. Chỉ xử lý cục bộ",
 "p14": "BlockSeen hoạt động hoàn toàn trên thiết bị, trong các tab và khung nhắn tin được hỗ trợ:",
 "p15": "<code>https://www.fbsbx.com/*</code> (chỉ hoạt động trên <code>/maw_proxy_page</code>)",
 "p16": "Trong các trang này, BlockSeen kiểm tra các tín hiệu xác nhận đã đọc, lượt xem Story/Reels/trang cá nhân, trạng thái đang gõ, trạng thái Online và sự kiện focus ngay trong bộ nhớ theo cài đặt của bạn. Nội dung tin nhắn và định danh người nhận/cuộc trò chuyện không bao giờ bị ghi log, lưu trữ hay truyền ra khỏi thiết bị.",
 "p17": "3. Lưu trữ cục bộ được dùng",
 "p18": "BlockSeen dùng các API lưu trữ có sẵn của Chrome, hoàn toàn trên thiết bị của bạn:",
 "p19": "<strong><code>chrome.storage.local</code>:</strong> Chỉ lưu sáu tùy chọn kiểu boolean của người dùng: <code>hideSeen</code>, <code>blockStoryView</code>, <code>blockTyping</code>, <code>blockOnlineStatus</code>, <code>focusGuard</code> và <code>preserveLocalUnread</code>.",
 "p20": "<strong><code>chrome.storage.session</code>:</strong> Lưu tạm các bộ đếm chẩn đoán theo tab đã được ẩn thông tin (vd. số lần chặn xác nhận đã đọc) và tên trạng thái hook/module để hiển thị trong popup. Mọi chuỗi chứa mã số định danh (từ 6 chữ số) hoặc nội dung tin nhắn đều bị loại bỏ trước khi lưu, và dữ liệu phiên tự xóa khi đóng trình duyệt.",
 "p21": "4. Lý do cần từng quyền",
 "p22": "Quyền / phạm vi host",
 "p23": "Vì sao cần",
 "p24": "Lưu ba tùy chọn bật/tắt trong <code>chrome.storage.local</code> và giữ các bộ đếm chẩn đoán theo tab đã ẩn thông tin trong <code>chrome.storage.session</code>.",
 "p25": "Nền tảng nhắn tin chính, nơi BlockSeen chặn xác nhận đã đọc gửi đi và hiển thị đúng trạng thái tab trên badge thanh công cụ và popup.",
 "p26": "Các nền tảng nhắn tin desktop phụ, gồm <code>/messages/*</code> và mini-chat Messenger trên bảng tin (các route không nhắn tin giữ hành vi focus nguyên bản).",
 "p27": "Chứa iframe proxy Messenger mã hóa (MAW) của Meta dùng cho chat mã hóa đầu cuối. Content script được chèn vào host này nhưng thoát ngay, không cài hook và không đọc gì, ở mọi đường dẫn trừ <code>/maw_proxy_page</code>.",
 "p28": "5. Thay đổi &amp; liên hệ",
 "p29": "Nếu chính sách này được cập nhật ở bản phát hành sau, phiên bản mới và ngày hiệu lực sẽ được đăng trong repository của dự án và liên kết từ trang Chrome Web Store. Nếu có câu hỏi hoặc cần hỗ trợ, hãy dùng liên kết hỗ trợ trên trang Chrome Web Store hoặc mở issue trong repository GitHub của dự án.",
 "p30": "&larr; Quay lại trang sản phẩm BlockSeen",
 "p31": "Chính sách quyền riêng tư",
 "p32": "Cài đặt",
 "p33": "Giấy phép MIT",
 "p34": "BlockSeen là tiện ích độc lập, không liên kết với, không được bảo trợ hay xác nhận bởi Meta Platforms, Inc. &ldquo;Messenger&rdquo; và &ldquo;Facebook&rdquo; là nhãn hiệu của Meta Platforms, Inc. Câu hỏi hỗ trợ có thể gửi qua trang hỗ trợ trên Chrome Web Store hoặc repository GitHub của dự án.",
 "p35": "Bật tùy chọn đọc DM ẩn danh, xem Story/Tin nổi bật/Reels ẩn danh, ẩn trạng thái đang gõ và ẩn trạng thái Online trên Instagram Web.",
 "p36": "Bật tùy chọn đọc DM ẩn danh, xem Story/trang cá nhân ẩn danh, ẩn trạng thái đang gõ và ẩn trạng thái Online trên TikTok Web.",
 "s0": "Hỗ trợ",
 "s1": "Hỗ trợ",
 "s2": "Hỗ trợ",
 "s3": "Báo lỗi, đề xuất tính năng hoặc đặt câu hỏi. Chọn công khai (issue trên GitHub) hoặc riêng tư (email).",
 "s4": "Trước khi báo lỗi",
 "s5": "Tải lại tab Messenger, Facebook, Instagram hoặc TikTok sau khi cài hoặc cập nhật BlockSeen.",
 "s6": "Kiểm tra lớp bảo vệ đã bật cho nền tảng đó trong popup (mỗi nền tảng có tab riêng).",
 "s7": "Các trang web thay đổi thường xuyên. Nếu tính năng ngừng hoạt động sau khi trang cập nhật, hãy báo kèm nền tảng và các bước.",
 "s8": "Gửi yêu cầu hỗ trợ",
 "s9": "Loại",
 "s10": "Lỗi",
 "s11": "Đề xuất tính năng",
 "s12": "Câu hỏi",
 "s13": "Nền tảng",
 "s14": "Khác / không chắc",
 "s15": "Tiêu đề",
 "s16": "Chuyện gì đã xảy ra? Các bước tái hiện, bạn mong đợi điều gì",
 "s17": "Chẩn đoán (không bắt buộc): popup &rarr; Chẩn đoán cục bộ &rarr; sao chép",
 "s18": "<strong>Issue trên GitHub là công khai.</strong> Đừng dán nội dung tin nhắn, tên, ID tài khoản hay ảnh chụp chat riêng tư. Dùng email cho những gì riêng tư.",
 "s19": "Mở issue trên GitHub",
 "s20": "Gửi yêu cầu",
 "s21": "<strong>Gửi yêu cầu</strong> gửi riêng tư tới email của nhà phát triển. Cloudflare Turnstile kiểm tra bạn là người thật; không lưu gì cả. <strong>Mở issue trên GitHub</strong> mở một issue công khai đã điền sẵn để bạn xem lại và tự gửi.",
 "s26": "Email của bạn (không bắt buộc, để mình trả lời)",
 "s22": "Cách liên hệ khác",
 "s23": "Email: <a href=\"mailto:contact@huythedev.com\">contact@huythedev.com</a>",
 "s24": "Các issue hiện có: <a href=\"https://github.com/huythedev/blockseen/issues\">github.com/huythedev/blockseen/issues</a>",
 "s25": "Lỗi bảo mật? Hãy gửi email thay vì mở issue công khai."
};
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var els = Array.prototype.slice.call(document.querySelectorAll("[data-i]"));
  els.forEach(function (el) { el._en = el.innerHTML; });
  var titleEn = document.title, titleVi = root.getAttribute("data-title-vi");
  var langBtn = document.getElementById("lang"), themeBtn = document.getElementById("theme");
  var demoLangIcon = document.getElementById("demoLangIcon"), demoThemeIcon = document.getElementById("demoThemeIcon");

  function labelTables() {
    Array.prototype.forEach.call(document.querySelectorAll("table"), function (t) {
      var heads = Array.prototype.map.call(t.querySelectorAll("thead th"), function (th) { return th.textContent.trim(); });
      Array.prototype.forEach.call(t.querySelectorAll("tbody tr"), function (tr) {
        Array.prototype.forEach.call(tr.children, function (td, i) { if (heads[i]) td.setAttribute("data-label", heads[i]); });
      });
    });
  }

  var SVG_FLAG_VN = '<svg class="flag-svg" viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" rx="2" fill="#da251d"/><polygon points="12,3.4 13.18,7.02 17,7.02 13.91,9.26 15.09,12.88 12,10.64 8.91,12.88 10.09,9.26 7,7.02 10.82,7.02" fill="#ffcd00"/></svg>';
  var SVG_FLAG_EN = '<svg class="flag-svg" viewBox="0 0 24 16" aria-hidden="true"><clipPath id="site-uk"><rect width="24" height="16" rx="2"/></clipPath><g clip-path="url(#site-uk)"><rect width="24" height="16" fill="#012169"/><path d="M0,0 L24,16 M24,0 L0,16" stroke="#ffffff" stroke-width="3.2"/><path d="M0,0 L24,16 M24,0 L0,16" stroke="#c8102e" stroke-width="1.6"/><path d="M12,0 V16 M0,8 H24" stroke="#ffffff" stroke-width="5.2"/><path d="M12,0 V16 M0,8 H24" stroke="#c8102e" stroke-width="3"/></g></svg>';
  var SVG_SUN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  var SVG_MOON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  var DEMO_COPY = {
    en: {
      count: "2/4 active",
      facebook: ["Facebook & Messenger", 'Hide "Seen" in chats', '<strong class="h-on">ON:</strong> Others won\'t see when you read Messenger &amp; FB chats (standard &amp; E2EE).', "Anonymous Stories & Reels", '<strong class="h-on">ON:</strong> Watch Facebook Stories &amp; Reels without appearing in viewer lists.', "Hide typing indicator", '<strong class="h-off">OFF:</strong> Others can see "is typing…" normally while you type.', "Hide online status", '<strong class="h-off">OFF:</strong> Your active green dot &amp; online status work normally.'],
      instagram: ["Instagram", 'Hide "Seen" in DMs', '<strong class="h-on">ON:</strong> Read Instagram Direct messages without sending Seen receipts.', "Anonymous Stories, Highlights & Reels", '<strong class="h-on">ON:</strong> Watch Instagram Stories, Highlights &amp; Reels without leaving a view.', "Hide typing indicator", '<strong class="h-off">OFF:</strong> Others can see when you are typing in Instagram DMs.', "Hide active status", '<strong class="h-off">OFF:</strong> Your Instagram active status is reported normally.'],
      tiktok: ["TikTok", 'Hide "Seen" in DMs', '<strong class="h-on">ON:</strong> Read TikTok Direct messages without sending read receipts.', "Anonymous Stories & Profile views", '<strong class="h-on">ON:</strong> View TikTok Stories &amp; profiles without triggering view history.', "Hide typing indicator", '<strong class="h-off">OFF:</strong> Others can see when you are typing in TikTok DMs.', "Hide online status", '<strong class="h-off">OFF:</strong> Your TikTok online status is reported normally.'],
    },
    vi: {
      count: "Bật 2/4",
      facebook: ["Facebook & Messenger", 'Ẩn "Đã xem" tin nhắn', '<strong class="h-on">Đang bật:</strong> Người khác không biết bạn đã đọc chat Messenger &amp; FB (thường &amp; E2EE).', "Xem Story & Reels ẩn danh", '<strong class="h-on">Đang bật:</strong> Xem Story &amp; Reels Facebook mà không hiện tên trong danh sách đã xem.', "Ẩn trạng thái đang gõ", '<strong class="h-off">Đang tắt:</strong> Người khác vẫn thấy "đang nhập…" như bình thường.', "Ẩn trạng thái Online", '<strong class="h-off">Đang tắt:</strong> Trạng thái Online của bạn hiển thị như bình thường.'],
      instagram: ["Instagram", 'Ẩn "Đã xem" tin nhắn DM', '<strong class="h-on">Đang bật:</strong> Đọc tin nhắn Instagram Direct mà không gửi trạng thái Đã xem.', "Xem Story, Tin nổi bật & Reels ẩn danh", '<strong class="h-on">Đang bật:</strong> Xem Story, Tin nổi bật &amp; Reels Instagram không để lại lượt xem.', "Ẩn trạng thái đang gõ", '<strong class="h-off">Đang tắt:</strong> Người khác vẫn thấy khi bạn đang nhập trong Instagram DM.', "Ẩn trạng thái hoạt động", '<strong class="h-off">Đang tắt:</strong> Trạng thái hoạt động Instagram hiển thị bình thường.'],
      tiktok: ["TikTok", 'Ẩn "Đã xem" tin nhắn DM', '<strong class="h-on">Đang bật:</strong> Đọc tin nhắn TikTok Direct mà không gửi xác nhận đã đọc.', "Xem Story & Trang cá nhân ẩn danh", '<strong class="h-on">Đang bật:</strong> Xem Story &amp; lướt trang cá nhân TikTok không lưu lịch sử lượt xem.', "Ẩn trạng thái đang gõ", '<strong class="h-off">Đang tắt:</strong> Người khác vẫn thấy khi bạn đang nhập trong TikTok DM.', "Ẩn trạng thái Online", '<strong class="h-off">Đang tắt:</strong> Trạng thái Online trên TikTok hiển thị bình thường.'],
    },
  };
  var demoTab = "facebook";
  var demoTabs = Array.prototype.slice.call(document.querySelectorAll("[data-demo-tab]"));
  function renderDemoTab() {
    if (!demoTabs.length) return;
    var pack = DEMO_COPY[lang === "vi" ? "vi" : "en"];
    var d = pack[demoTab] || pack.facebook;
    demoTabs.forEach(function (b) {
      var active = b.getAttribute("data-demo-tab") === demoTab;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    var setT = function (id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    var setH = function (id, html) { var el = document.getElementById(id); if (el) el.innerHTML = html; };
    setT("demoCardTitle", d[0]);
    setT("demoCardCount", pack.count);
    setT("demoRow1Title", d[1]); setH("demoRow1Hint", d[2]);
    setT("demoRow2Title", d[3]); setH("demoRow2Hint", d[4]);
    setT("demoRow3Title", d[5]); setH("demoRow3Hint", d[6]);
    setT("demoRow4Title", d[7]); setH("demoRow4Hint", d[8]);
  }
  demoTabs.forEach(function (b) {
    b.addEventListener("click", function () {
      demoTab = b.getAttribute("data-demo-tab") || "facebook";
      renderDemoTab();
    });
  });

  var lang;
  function setLang(l, save) {
    lang = l;
    els.forEach(function (el) { el.innerHTML = l === "vi" ? VI[el.getAttribute("data-i")] : el._en; });
    root.lang = l;
    document.title = l === "vi" && titleVi ? titleVi : titleEn;
    labelTables();
    if (langBtn) {
      langBtn.innerHTML = l === "vi" ? SVG_FLAG_EN : SVG_FLAG_VN;
      var langLabel = l === "vi" ? "Switch to English" : "Chuyển sang tiếng Việt";
      langBtn.setAttribute("aria-label", langLabel);
      langBtn.setAttribute("title", langLabel);
    }
    if (demoLangIcon) {
      demoLangIcon.innerHTML = l === "vi" ? SVG_FLAG_EN.replace("site-uk", "demo-uk") : SVG_FLAG_VN;
    }
    renderDemoTab();
    refreshTheme();
    if (save) put("bs-lang", l);
  }

  function effectiveTheme() {
    return root.dataset.theme || (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  }
  function refreshTheme() {
    var dark = effectiveTheme() === "dark";
    if (themeBtn) {
      themeBtn.innerHTML = dark ? SVG_SUN : SVG_MOON;
      var themeLabel = lang === "vi" ? (dark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối") : (dark ? "Switch to light theme" : "Switch to dark theme");
      themeBtn.setAttribute("aria-label", themeLabel);
      themeBtn.setAttribute("title", themeLabel);
    }
    if (demoThemeIcon) {
      demoThemeIcon.innerHTML = (dark ? SVG_SUN : SVG_MOON).replace(/width="16" height="16"/, 'width="13" height="13"');
    }
  }

  if (langBtn) langBtn.addEventListener("click", function () { setLang(lang === "vi" ? "en" : "vi", true); });
  if (themeBtn) themeBtn.addEventListener("click", function () {
    var next = effectiveTheme() === "dark" ? "light" : "dark";
    root.dataset.theme = next; put("bs-theme", next); refreshTheme();
  });
  if (window.matchMedia) {
    var mq = matchMedia("(prefers-color-scheme: dark)");
    var onChange = function () { if (!get("bs-theme")) refreshTheme(); };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
  }

  var saved = get("bs-lang");
  var initial = saved || ((navigator.language || "").toLowerCase().indexOf("vi") === 0 ? "vi" : "en");
  setLang(initial, false);
})();
