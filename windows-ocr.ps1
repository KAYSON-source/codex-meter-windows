$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$fileType = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$streamType = [Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$decoderType = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$bitmapType = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$engineType = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$resultType = [Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Wait-MeterOperation($op,[Type]$type) {
 $task = $asTask.MakeGenericMethod($type).Invoke($null,@($op))
 $task.GetAwaiter().GetResult()
}
$file = Wait-MeterOperation ($fileType::GetFileFromPathAsync($env:METER_OCR_IMAGE)) $fileType
$stream = Wait-MeterOperation ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) $streamType
$decoder = Wait-MeterOperation ($decoderType::CreateAsync($stream)) $decoderType
$bitmap = Wait-MeterOperation ($decoder.GetSoftwareBitmapAsync()) $bitmapType
$engine = $engineType::TryCreateFromUserProfileLanguages()
foreach ($language in $engineType::AvailableRecognizerLanguages) {
 if ($language.LanguageTag -like 'zh-Hans*' -or $language.LanguageTag -eq 'zh-CN') { $engine = $engineType::TryCreateFromLanguage($language); break }
}
$result = Wait-MeterOperation ($engine.RecognizeAsync($bitmap)) $resultType
$lines = @(foreach ($line in $result.Lines) {
 $word = @($line.Words)[0]
 $box = @($word.BoundingRect)[0]
 $left = [double](@($box.X)[0])
 $top = [double](@($box.Y)[0])
 $height = [double](@($box.Height)[0])
 $widthPx = [double](@($bitmap.PixelWidth)[0])
 $heightPx = [double](@($bitmap.PixelHeight)[0])
 @{text=$line.Text;x=($left / $widthPx);y=(($top + ($height / 2)) / $heightPx);h=($height / $heightPx)}
})
ConvertTo-Json -InputObject $lines -Compress
