#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface Meter : NSObject <NSApplicationDelegate>
@property(strong) NSWindow *window;
@property(strong) WKWebView *view;
@property(strong) NSTask *task;
@end

@implementation Meter
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    NSMenu *bar = [NSMenu new];
    NSMenuItem *root = [bar addItemWithTitle:@"Codex Meter" action:nil keyEquivalent:@""];
    NSMenu *menu = [NSMenu new];
    root.submenu = menu;
    [menu addItemWithTitle:@"打开三人看板" action:@selector(board:) keyEquivalent:@"b"].target = self;
    [menu addItemWithTitle:@"导入配对文件并同步…" action:@selector(pair:) keyEquivalent:@"o"].target = self;
    [menu addItemWithTitle:@"刷新月报" action:@selector(refresh:) keyEquivalent:@"r"].target = self;
    [menu addItemWithTitle:@"关闭窗口" action:@selector(performClose:) keyEquivalent:@"w"];
    [menu addItemWithTitle:@"退出 Codex Meter" action:@selector(terminate:) keyEquivalent:@"q"];
    NSApp.mainMenu = bar;
    self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,980,760)
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.releasedWhenClosed = NO;
    self.window.title = @"Codex Meter";
    self.window.contentMinSize = NSMakeSize(425,420);
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    config.defaultWebpagePreferences.allowsContentJavaScript = NO;
    self.view = [[WKWebView alloc] initWithFrame:self.window.contentView.bounds configuration:config];
    self.window.contentView = self.view;
    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [self.view loadHTMLString:@"<body style='background:#f5f6f2;color:#103e39;text-align:center;padding-top:25vh;font:18px system-ui'>正在读取本机 Codex 用量…</body>" baseURL:nil];
    [self refresh:nil];
    [NSTimer scheduledTimerWithTimeInterval:60 target:self selector:@selector(refresh:) userInfo:nil repeats:YES];
}
- (void)board:(id)sender {
    [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:@"https://codex-meter-trio.xmwhy66.workers.dev/"]];
}
- (void)pair:(id)sender {
    NSOpenPanel *panel=[NSOpenPanel openPanel];
    panel.message=@"选择自己的 .meter 文件。应用运行时会自动向三人看板同步额度变化和日期，不上传聊天或文件内容。";
    panel.prompt=@"启用同步";
    if ([panel runModal]!=NSModalResponseOK) return;
    NSTask *task=[NSTask new];
    task.executableURL=[NSBundle.mainBundle URLForAuxiliaryExecutable:@"meter-report"];
    task.arguments=@[panel.URL.path];
    if ([task launchAndReturnError:nil]) {
        [task waitUntilExit];
        if (!task.terminationStatus) { [self refresh:nil]; return; }
    }
    NSAlert *alert=[NSAlert new];
    alert.messageText=@"导入失败，请选择有效的 .meter 配对文件。";
    [alert runModal];
}
- (void)refresh:(id)sender {
    if (self.task) return;
    NSTask *task = [NSTask new];
    task.executableURL = [NSBundle.mainBundle URLForAuxiliaryExecutable:@"meter-report"];
    NSPipe *pipe = [NSPipe pipe];
    task.standardOutput = pipe;
    self.task = task;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSString *html = nil;
        if ([task launchAndReturnError:nil]) {
            NSData *data = [pipe.fileHandleForReading readDataToEndOfFile];
            [task waitUntilExit];
            if (task.terminationStatus == 0) html = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            self.task = nil;
            [self.view loadHTMLString:html ?: @"无法生成月报，请按 ⌘R 重试。" baseURL:nil];
        });
    });
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender { return YES; }
- (void)applicationWillTerminate:(NSNotification *)note { if (self.task.running) [self.task terminate]; }
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        Meter *delegate = [Meter new];
        app.delegate = delegate;
        [app run];
    }
    return 0;
}
