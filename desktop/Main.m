#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface DesktopApp : NSObject <NSApplicationDelegate, WKNavigationDelegate>
@property NSWindow *window;
@property WKWebView *web;
@property NSTextField *status;
@property NSURL *endpoint;
@property NSURL *workspace;
@property NSTask *server;
@property NSPipe *output;
@property NSMutableData *startupOutput;
@property (copy) NSString *apiKey;
@end

@implementation DesktopApp

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    self.apiKey = NSProcessInfo.processInfo.environment[@"DEEPSEEK_API_KEY"] ?: @"";
    self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1230, 790)
        styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title = @"KestrelFrame";
    self.window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua];
    self.window.minSize = NSMakeSize(640, 500);
    self.window.releasedWhenClosed = NO;
    self.web = [[WKWebView alloc] initWithFrame:NSZeroRect];
    self.web.navigationDelegate = self;
    self.status = [NSTextField labelWithString:@"正在连接本地工作台…"];
    self.status.lineBreakMode = NSLineBreakByTruncatingMiddle;
    [self.status setContentCompressionResistancePriority:NSLayoutPriorityDefaultLow forOrientation:NSLayoutConstraintOrientationHorizontal];

    NSButton *open = [NSButton buttonWithTitle:@"打开工作区…" target:self action:@selector(openWorkspace:)];
    NSButton *settings = [NSButton buttonWithTitle:@"模型连接…" target:self action:@selector(configureModel:)];
    NSView *spacer = [NSView new];
    [spacer setContentHuggingPriority:NSLayoutPriorityDefaultLow forOrientation:NSLayoutConstraintOrientationHorizontal];
    NSStackView *strip = [NSStackView stackViewWithViews:@[self.status, spacer, open, settings]];
    strip.spacing = 10;
    strip.edgeInsets = NSEdgeInsetsMake(8, 16, 8, 16);

    NSView *content = [NSView new];
    for (NSView *view in @[strip, self.web]) {
        view.translatesAutoresizingMaskIntoConstraints = NO;
        [content addSubview:view];
    }
    [NSLayoutConstraint activateConstraints:@[
        [strip.topAnchor constraintEqualToAnchor:content.topAnchor],
        [strip.leadingAnchor constraintEqualToAnchor:content.leadingAnchor],
        [strip.trailingAnchor constraintEqualToAnchor:content.trailingAnchor],
        [self.web.topAnchor constraintEqualToAnchor:strip.bottomAnchor],
        [self.web.bottomAnchor constraintEqualToAnchor:content.bottomAnchor],
        [self.web.leadingAnchor constraintEqualToAnchor:content.leadingAnchor],
        [self.web.trailingAnchor constraintEqualToAnchor:content.trailingAnchor],
    ]];
    self.window.contentView = content;
    [self installMenu];
    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [self showWelcome];
    [self connectToExisting];
}

- (void)installMenu {
    NSMenu *menu = [NSMenu new];
    NSMenuItem *appItem = [NSMenuItem new];
    appItem.submenu = [[NSMenu alloc] initWithTitle:@"KestrelFrame"];
    [appItem.submenu addItemWithTitle:@"退出 KestrelFrame" action:@selector(terminate:) keyEquivalent:@"q"];
    [menu addItem:appItem];

    NSMenuItem *file = [[NSMenuItem alloc] initWithTitle:@"文件" action:nil keyEquivalent:@""];
    file.submenu = [[NSMenu alloc] initWithTitle:@"文件"];
    [file.submenu addItemWithTitle:@"打开工作区…" action:@selector(openWorkspace:) keyEquivalent:@"o"].target = self;
    [file.submenu addItemWithTitle:@"模型连接…" action:@selector(configureModel:) keyEquivalent:@","].target = self;
    [menu addItem:file];
    NSApp.mainMenu = menu;
}

- (void)showWelcome {
    [self.web loadHTMLString:
        @"<meta charset='utf-8'><style>"
        "body{font:16px -apple-system,sans-serif;background:#fafaf7;color:#222825;display:grid;place-items:center;height:100vh;margin:0}"
        "main{max-width:420px;padding:26px}p{line-height:1.7;color:#606b64}</style>"
        "<main><h1>KestrelFrame</h1><p>打开一个本地项目目录开始聊天。连接 DeepSeek 后，Agent 可以读取工作区、制定计划并提出文件变更。</p></main>"
        baseURL:nil];
}

- (void)connectToExisting {
    NSURL *address = [NSURL URLWithString:@"http://127.0.0.1:4173"];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[address URLByAppendingPathComponent:@"api/sessions"]];
    request.timeoutInterval = 2;
    [request setValue:@"1" forHTTPHeaderField:@"X-Local-Harness"];
    [[[NSURLSession sharedSession] dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        id payload = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] : nil;
        dispatch_async(dispatch_get_main_queue(), ^{
            if (self.workspace || self.endpoint) return;
            if ([(NSHTTPURLResponse *)response statusCode] == 200 && [payload isKindOfClass:NSDictionary.class]
                && [payload[@"application"] isEqual:@"kestrelframe"] && [payload[@"model"] isKindOfClass:NSString.class] && [payload[@"sessions"] isKindOfClass:NSArray.class]) {
                [self loadAddress:address label:payload[@"workspace"] ?: @"演示工作区"];
            } else {
                self.status.stringValue = @"请选择工作区";
            }
        });
    }] resume];
}

- (void)openWorkspace:(id)sender {
    NSOpenPanel *picker = NSOpenPanel.openPanel;
    picker.canChooseFiles = NO;
    picker.canChooseDirectories = YES;
    picker.allowsMultipleSelection = NO;
    picker.prompt = @"打开工作区";
    [picker beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        if (response != NSModalResponseOK || !picker.URL) return;
        self.workspace = picker.URL;
        [self startServer];
    }];
}

- (void)configureModel:(id)sender {
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"连接 DeepSeek";
    alert.informativeText = @"API Key 仅在本次客户端运行中使用。留空可使用离线演示。";
    NSSecureTextField *field = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0, 0, 320, 24)];
    field.stringValue = self.apiKey;
    alert.accessoryView = field;
    [alert addButtonWithTitle:@"应用"];
    [alert addButtonWithTitle:@"取消"];
    alert.window.initialFirstResponder = field;
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        if (response != NSAlertFirstButtonReturn) return;
        self.apiKey = [field.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        if (self.workspace) [self startServer];
        else [self openWorkspace:nil];
    }];
}

- (NSString *)nodeExecutable {
    NSDictionary *environment = NSProcessInfo.processInfo.environment;
    NSMutableArray<NSString *> *candidates = [NSMutableArray new];
    if (environment[@"NODE_BINARY"]) [candidates addObject:environment[@"NODE_BINARY"]];
    for (NSString *directory in [environment[@"PATH"] componentsSeparatedByString:@":"]) {
        if (directory.length) [candidates addObject:[directory stringByAppendingPathComponent:@"node"]];
    }
    [candidates addObjectsFromArray:@[
        @"/opt/homebrew/bin/node", @"/usr/local/bin/node", @"/opt/local/bin/node",
        @"/Applications/ChatGPT.app/Contents/Resources/node"
    ]];
    for (NSString *path in candidates) {
        if ([NSFileManager.defaultManager isExecutableFileAtPath:path]) return path;
    }
    return nil;
}

- (void)startServer {
    NSString *node = [self nodeExecutable];
    NSURL *entry = [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"runtime/src/web.js"];
    if (!node || !entry) {
        self.status.stringValue = @"找不到 Node.js。请安装 Node.js 22+。";
        return;
    }
    [self stopServer];
    NSURL *workspace = self.workspace;
    self.status.stringValue = [@"正在启动 " stringByAppendingString:workspace.lastPathComponent];

    NSTask *process = [NSTask new];
    NSPipe *pipe = [NSPipe pipe];
    process.executableURL = [NSURL fileURLWithPath:node];
    NSMutableArray *arguments = [@[[entry path], @"--root", workspace.path, @"--port", @"0"] mutableCopy];
    if (self.apiKey.length == 0) [arguments addObject:@"--demo"];
    process.arguments = arguments;
    NSMutableDictionary *environment = [NSProcessInfo.processInfo.environment mutableCopy];
    [environment removeObjectsForKeys:@[@"HARNESS_BASE_URL", @"HARNESS_API_KEY", @"HARNESS_MODEL"]];
    environment[@"DEEPSEEK_API_KEY"] = self.apiKey;
    process.environment = environment;
    process.standardOutput = pipe;
    process.standardError = pipe;
    self.startupOutput = [NSMutableData new];
    self.server = process;
    self.output = pipe;
    __weak DesktopApp *weakSelf = self;
    __weak NSTask *weakProcess = process;
    pipe.fileHandleForReading.readabilityHandler = ^(NSFileHandle *handle) {
        NSData *data = handle.availableData;
        if (!data.length) {
            handle.readabilityHandler = nil;
            return;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            DesktopApp *app = weakSelf;
            if (!app || app.server != weakProcess || app.endpoint) return;
            [app.startupOutput appendData:data];
            NSString *text = [[NSString alloc] initWithData:app.startupOutput encoding:NSUTF8StringEncoding];
            for (NSString *line in [text componentsSeparatedByString:@"\n"]) {
                if (![line hasPrefix:@"KestrelFrame · "]) continue;
                NSRange prefix = [line rangeOfString:@"http://127.0.0.1:"];
                if (prefix.location == NSNotFound) continue;
                NSURL *address = [NSURL URLWithString:[line substringFromIndex:prefix.location]];
                if (address.port) [app loadAddress:address label:workspace.path];
            }
        });
    };
    process.terminationHandler = ^(NSTask *finished) {
        dispatch_async(dispatch_get_main_queue(), ^{
            DesktopApp *app = weakSelf;
            if (!app || app.server != finished) return;
            app.status.stringValue = @"工作区服务已退出，请检查 Node.js 版本和目录权限。";
            app.endpoint = nil;
            [app showWelcome];
        });
    };
    NSError *error;
    if (![process launchAndReturnError:&error]) {
        [self stopServer];
        self.status.stringValue = [@"无法启动工作区服务：" stringByAppendingString:error.localizedDescription];
    }
}

- (void)loadAddress:(NSURL *)address label:(NSString *)label {
    self.endpoint = address;
    self.status.stringValue = label;
    self.status.toolTip = label;
    [self.web loadRequest:[NSURLRequest requestWithURL:address]];
}

- (void)stopServer {
    self.output.fileHandleForReading.readabilityHandler = nil;
    if (self.server.isRunning) [self.server terminate];
    self.server = nil;
    self.output = nil;
    self.endpoint = nil;
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL *url = action.request.URL;
    BOOL local = [url.scheme isEqualToString:@"http"] && [url.host isEqualToString:@"127.0.0.1"]
        && [url.port isEqual:self.endpoint.port];
    decisionHandler(local || [url.absoluteString isEqualToString:@"about:blank"] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender { return YES; }
- (void)applicationWillTerminate:(NSNotification *)notification { [self stopServer]; }

@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        DesktopApp *delegate = [DesktopApp new];
        app.delegate = delegate;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        [app run];
    }
    return 0;
}
