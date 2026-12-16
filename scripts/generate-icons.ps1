# Generates the PWA / favicon raster assets for MONOCHORD ST-1.
# Usage (from repo root):  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
# Requires Windows PowerShell 5.1+ with System.Drawing (built into Windows).

Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$iconsDir = Join-Path $root 'public\icons'
if (-not (Test-Path $iconsDir)) { New-Item -ItemType Directory -Path $iconsDir | Out-Null }

function New-RoundRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-ArcPen([System.Drawing.Color]$color, [float]$width) {
    $pen = New-Object System.Drawing.Pen($color, $width)
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    return $pen
}

function New-Color([string]$hex, [int]$alpha = 255) {
    $c = [System.Drawing.ColorTranslator]::FromHtml($hex)
    return [System.Drawing.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
}

function Draw-Icon([int]$size, [string]$outPath, [bool]$maskable) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias

    $rect = New-Object System.Drawing.RectangleF(0, 0, $size, $size)
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, (New-Color '#262c2e'), (New-Color '#070909'), 90.0)
    $g.FillRectangle($bg, $rect)
    $bg.Dispose()

    # Soft emerald / amber ambient glow behind the gauge.
    $glowBrush = New-Object System.Drawing.Drawing2D.GraphicsPath
    $glowBrush.AddEllipse($size * 0.16, $size * 0.10, $size * 0.68, $size * 0.68)
    $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($glowBrush)
    $pgb.CenterColor = (New-Color '#3df2a3' 30)
    $pgb.SurroundColors = @((New-Color '#3df2a3' 0))
    $g.FillPath($pgb, $glowBrush)
    $pgb.Dispose(); $glowBrush.Dispose()

    $scale = if ($maskable) { 0.92 } else { 1.0 }
    $cx = $size / 2.0
    $pivotY = $size * 0.615
    $R = $size * 0.275 * $scale
    $stroke = $size * 0.042 * $scale
    $pivotX = $cx

    # Recessed gauge plate: subtle disc + arc shadow.
    $shadowPen = New-ArcPen (New-Color '#000000' 110) ($stroke * 1.5)
    $g.DrawArc($shadowPen, [float]($pivotX - $R), [float]($pivotY - $R), [float]($R * 2), [float]($R * 2), 181, 178)
    $shadowPen.Dispose()

    # Base arc (dim metal track).
    $basePen = New-ArcPen (New-Color '#3a4543') $stroke
    $g.DrawArc($basePen, [float]($pivotX - $R), [float]($pivotY - $R), [float]($R * 2), [float]($R * 2), 180, 180)
    $basePen.Dispose()

    # Colour zones: flat amber (left), sweet-spot emerald (top), sharp coral (right).
    $zoneInset = $stroke * 0.15
    $zr = $R - $zoneInset
    $zoneWidth = $stroke * 0.55
    $flatPen = New-ArcPen (New-Color '#ffb02e') $zoneWidth
    $g.DrawArc($flatPen, [float]($pivotX - $zr), [float]($pivotY - $zr), [float]($zr * 2), [float]($zr * 2), 181, 72)
    $flatPen.Dispose()
    $tunePen = New-ArcPen (New-Color '#3df2a3') ($zoneWidth * 1.25)
    $g.DrawArc($tunePen, [float]($pivotX - $zr), [float]($pivotY - $zr), [float]($zr * 2), [float]($zr * 2), 263, 14)
    $tunePen.Dispose()
    $sharpPen = New-ArcPen (New-Color '#ff5e52') $zoneWidth
    $g.DrawArc($sharpPen, [float]($pivotX - $zr), [float]($pivotY - $zr), [float]($zr * 2), [float]($zr * 2), 287, 72)
    $sharpPen.Dispose()

    # Tick marks around the inside of the arc.
    $tickPen = New-Object System.Drawing.Pen((New-Color '#9fb0aa' 180), [float]($size * 0.007 * $scale))
    $tickPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $tickPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    for ($i = 0; $i -le 10; $i++) {
        $deg = 180 + $i * 18
        $rad = $deg * [Math]::PI / 180.0
        $r1 = $R - $stroke * 0.95
        $r2 = $R - $stroke * 0.55
        $x1 = $pivotX + [Math]::Cos($rad) * $r1
        $y1 = $pivotY + [Math]::Sin($rad) * $r1
        $x2 = $pivotX + [Math]::Cos($rad) * $r2
        $y2 = $pivotY + [Math]::Sin($rad) * $r2
        $g.DrawLine($tickPen, [float]$x1, [float]$y1, [float]$x2, [float]$y2)
    }
    $tickPen.Dispose()

    # Needle pointing slightly flat — amber with a dark outline and glow.
    $needleAngle = 241.0 * [Math]::PI / 180.0
    $needleLen = $R * 0.86
    $tipX = $pivotX + [Math]::Cos($needleAngle) * $needleLen
    $tipY = $pivotY + [Math]::Sin($needleAngle) * $needleLen
    $needleWidth = $size * 0.032 * $scale
    $needlePath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $nx = - [Math]::Sin($needleAngle)
    $ny = [Math]::Cos($needleAngle)
    $baseHalf = $needleWidth * 0.72
    $tailX = $pivotX - [Math]::Cos($needleAngle) * $R * 0.14
    $tailY = $pivotY - [Math]::Sin($needleAngle) * $R * 0.14
    $pts = New-Object 'System.Drawing.PointF[]' 5
    $pts[0] = [System.Drawing.PointF]::new([float]$tipX, [float]$tipY)
    $pts[1] = [System.Drawing.PointF]::new([float]($pivotX + $nx * $needleWidth), [float]($pivotY + $ny * $needleWidth))
    $pts[2] = [System.Drawing.PointF]::new([float]$pivotX, [float]$pivotY)
    $pts[3] = [System.Drawing.PointF]::new([float]$tailX, [float]$tailY)
    $pts[4] = [System.Drawing.PointF]::new([float]($pivotX - $nx * $needleWidth), [float]($pivotY - $ny * $needleWidth))
    $needlePath.AddPolygon($pts)
    # glow
    $glowPen = New-Object System.Drawing.Pen((New-Color '#ffb02e' 70), [float]($needleWidth * 2.2))
    $glowPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $glowPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($glowPen, [float]$pivotX, [float]$pivotY, [float]$tipX, [float]$tipY)
    $glowPen.Dispose()

    $needleBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF($pivotX, $pivotY)),
        (New-Object System.Drawing.PointF($tipX, $tipY)),
        (New-Color '#ffd27a'), (New-Color '#ff9d1c'))
    $g.FillPath($needleBrush, $needlePath)
    $needleBrush.Dispose()
    $needleOutline = New-Object System.Drawing.Pen((New-Color '#3a2200' 200), [float]($size * 0.004 * $scale))
    $g.DrawPath($needleOutline, $needlePath)
    $needleOutline.Dispose()
    $needlePath.Dispose()

    # Hub.
    $hubOuter = $size * 0.052 * $scale
    $hubInner = $size * 0.027 * $scale
    $hubBrush = New-Object System.Drawing.SolidBrush((New-Color '#101514'))
    $g.FillEllipse($hubBrush, [float]($pivotX - $hubOuter), [float]($pivotY - $hubOuter), [float]($hubOuter * 2), [float]($hubOuter * 2))
    $hubBrush.Dispose()
    $hubRing = New-Object System.Drawing.Pen((New-Color '#4a5552'), [float]($size * 0.008 * $scale))
    $g.DrawEllipse($hubRing, [float]($pivotX - $hubOuter), [float]($pivotY - $hubOuter), [float]($hubOuter * 2), [float]($hubOuter * 2))
    $hubRing.Dispose()
    $hubCore = New-Object System.Drawing.SolidBrush((New-Color '#ffb02e'))
    $g.FillEllipse($hubCore, [float]($pivotX - $hubInner), [float]($pivotY - $hubInner), [float]($hubInner * 2), [float]($hubInner * 2))
    $hubCore.Dispose()

    # Wordmark.
    $fontSize = [float]($size * 0.105)
    $font = New-Object System.Drawing.Font('Arial', $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $text = 'ST-1'
    $textBrush = New-Object System.Drawing.SolidBrush((New-Color '#eef2ed'))
    $textY = $pivotY + $size * 0.205
    $g.DrawString($text, $font, $textBrush, (New-Object System.Drawing.PointF($cx, $textY)), $sf)
    # small emerald rule under the wordmark
    $rulePen = New-ArcPen (New-Color '#3df2a3') ([float]($size * 0.013))
    $ruleY = $pivotY + $size * 0.275
    $g.DrawLine($rulePen, [float]($cx - $size * 0.085), [float]$ruleY, [float]($cx + $size * 0.085), [float]$ruleY)
    $rulePen.Dispose()
    $textBrush.Dispose(); $sf.Dispose(); $font.Dispose()

    $g.Dispose()
    $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Host "wrote $outPath"
}

Draw-Icon 192 (Join-Path $iconsDir 'icon-192.png') $false
Draw-Icon 512 (Join-Path $iconsDir 'icon-512.png') $false
Draw-Icon 512 (Join-Path $iconsDir 'icon-maskable-512.png') $true
Draw-Icon 180 (Join-Path $iconsDir 'apple-touch-icon.png') $false
