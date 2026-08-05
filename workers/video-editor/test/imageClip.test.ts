import { describe, it, expect } from "vitest";
import { dimensionProbeArgs, parseDimensions, imageToVideoClipArgs } from "../src/imageClip";

describe("dimensionProbeArgs / parseDimensions", () => {
  it("builds the ffprobe args for a bare WxH on stdout", () => {
    expect(dimensionProbeArgs("/tmp/in.mp4")).toEqual([
      "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", "/tmp/in.mp4",
    ]);
  });

  it("parses a WxH pair from stdout", () => {
    expect(parseDimensions("1920x1080\n")).toEqual({ width: 1920, height: 1080 });
  });

  it("throws a clear error when ffprobe didn't return dimensions", () => {
    expect(() => parseDimensions("N/A\n")).toThrow(/dimensões/);
  });
});

describe("imageToVideoClipArgs", () => {
  it("builds the ffmpeg args to loop an image into a silent video clip matching the target resolution", () => {
    expect(imageToVideoClipArgs("/tmp/photo.jpg", "/tmp/out.mp4", { width: 1280, height: 720, durationSec: 3 })).toEqual([
      "-y",
      "-loop", "1", "-i", "/tmp/photo.jpg",
      "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
      "-t", "3",
      "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
      "-r", "30",
      "-c:v", "libx264", "-c:a", "aac", "-shortest",
      "/tmp/out.mp4",
    ]);
  });

  it("honors a custom fps", () => {
    const args = imageToVideoClipArgs("/tmp/photo.jpg", "/tmp/out.mp4", { width: 640, height: 480, durationSec: 5, fps: 24 });
    expect(args).toContain("-r");
    expect(args[args.indexOf("-r") + 1]).toBe("24");
  });
});
