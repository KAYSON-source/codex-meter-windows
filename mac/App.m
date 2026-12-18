#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface Meter : NSObject <NSApplicationDelegate,WKNavigationDelegate>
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
    [menu addItemWithTitle:@"查看三人总览" action:@selector(board:) keyEquivalent:@"b"].target = self;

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
    self.view.navigationDelegate=self;
    self.window.contentView = self.view;
    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [self.view loadHTMLString:@"<body style='background:#f5f6f2;color:#103e39;text-align:center;padding-top:25vh;font:18px system-ui'>正在读取本机 Codex 用量…</body>" baseURL:nil];
    [self refresh:nil];
    [NSTimer scheduledTimerWithTimeInterval:60 target:self selector:@selector(refresh:) userInfo:nil repeats:YES];
}
- (void)board:(id)sender {
    NSURL *dir=[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
    NSString *device=[NSString stringWithContentsOfURL:[dir URLByAppendingPathComponent:@"Codex Meter/installation.id"] encoding:NSUTF8StringEncoding error:nil];
    NSString *address=@"https://codex-meter-trio.xmwhy66.workers.dev/";
    if(device.length==32) address=[address stringByAppendingFormat:@"#device-%@",[device substringToIndex:8]];
    [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:address]];
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url=action.request.URL;
    if ([url.scheme isEqual:@"about"] || !url) { decision(WKNavigationActionPolicyAllow); return; }
    decision(WKNavigationActionPolicyCancel);
    if ([url.scheme isEqual:@"meter"] && [url.host isEqual:@"folder"]) {
        NSURL *root=[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
        NSURL *dir=[root URLByAppendingPathComponent:@"Codex Meter/Top chats" isDirectory:YES];
        [NSFileManager.defaultManager createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
        [NSWorkspace.sharedWorkspace openURL:dir]; return;
    }
    if ([url.scheme isEqual:@"https"]) { [self board:nil]; return; }
    if ([url.scheme isEqual:@"meter"] && [url.host isEqual:@"sync"]) { [self refresh:@"sync"];return; }
    if (![url.scheme isEqual:@"meter"] || ![url.host isEqual:@"choose"] || self.task) return;
    NSTask *task=[NSTask new];
    task.executableURL=[NSBundle.mainBundle URLForAuxiliaryExecutable:@"meter-report"];
    task.arguments=@[@"--role",url.lastPathComponent];
    self.task=task;
    self.window.title=@"正在加入看板…";
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        BOOL ok=[task launchAndReturnError:nil];
        if(ok){[task waitUntilExit];ok=task.terminationStatus==0;}
        dispatch_async(dispatch_get_main_queue(), ^{
            self.task=nil;
            self.window.title=@"Codex Meter";
            if(ok){[self refresh:@"sync"];return;}
            NSAlert *alert=[NSAlert new];alert.messageText=@"未能选择成员，请检查网络后重试。";[alert runModal];
        });
    });
}
- (void)refresh:(id)sender {
    if (self.task) return;
    NSTask *task = [NSTask new];
    task.executableURL = [NSBundle.mainBundle URLForAuxiliaryExecutable:@"meter-report"];
    if ([sender isEqual:@"sync"]) {task.arguments=@[@"--sync"]; self.window.title=@"正在核对上传…";}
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
            self.task = nil; self.window.title=@"Codex Meter";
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
