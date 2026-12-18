#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
int main(int argc, const char **argv) {
 @autoreleasepool {
  if (argc!=2) return 2;
  NSURL *url=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
  VNRecognizeTextRequest *r=[VNRecognizeTextRequest new];
  r.recognitionLevel=VNRequestTextRecognitionLevelAccurate;
  r.recognitionLanguages=@[@"zh-Hans",@"en-US"];
  r.usesLanguageCorrection=NO;
  VNImageRequestHandler *handler=[[VNImageRequestHandler alloc] initWithURL:url options:@{}];
  if(![handler performRequests:@[r] error:nil]) return 1;
  NSMutableArray *lines=[NSMutableArray array];
  for(VNRecognizedTextObservation *o in r.results) {
   VNRecognizedText *text=[o topCandidates:1].firstObject;
   if(!text) continue;
   CGRect box=o.boundingBox;
   [lines addObject:@{@"x":@(box.origin.x),@"y":@(1-CGRectGetMidY(box)),@"h":@(box.size.height),@"text":text.string}];
  }
  [[NSFileHandle fileHandleWithStandardOutput] writeData:[NSJSONSerialization dataWithJSONObject:lines options:0 error:nil]];
 }
 return 0;
}
