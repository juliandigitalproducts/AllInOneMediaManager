// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Built-in ComfyUI workflows (API format, core nodes only) and default cloud
 * models per tool. `{{name}}` placeholders are filled by genai.fillWorkflow:
 * image, mask, prompt, negative, seed plus the tool-specific values.
 */

export const WORKFLOWS: Record<string, object> = {
  upscale: {
    '1': { class_type: 'LoadImage', inputs: { image: '{{image}}' } },
    '2': { class_type: 'UpscaleModelLoader', inputs: { model_name: '{{upscaleModel}}' } },
    '3': { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['2', 0], image: ['1', 0] } },
    '4': { class_type: 'SaveImage', inputs: { images: ['3', 0], filename_prefix: 'AIOMM_upscale' } },
  },
  editor: {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{checkpoint}}' } },
    '2': { class_type: 'LoadImage', inputs: { image: '{{image}}' } },
    '3': { class_type: 'VAEEncode', inputs: { pixels: ['2', 0], vae: ['1', 2] } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['1', 1] } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: '{{negative}}', clip: ['1', 1] } },
    '6': {
      class_type: 'KSampler',
      inputs: { model: ['1', 0], seed: '{{seed}}', steps: '{{steps}}', cfg: '{{cfg}}', sampler_name: 'dpmpp_2m', scheduler: 'karras', positive: ['4', 0], negative: ['5', 0], latent_image: ['3', 0], denoise: '{{strength}}' },
    },
    '7': { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['1', 2] } },
    '8': { class_type: 'SaveImage', inputs: { images: ['7', 0], filename_prefix: 'AIOMM_edit' } },
  },
  img2video: {
    '1': { class_type: 'ImageOnlyCheckpointLoader', inputs: { ckpt_name: '{{checkpoint}}' } },
    '2': { class_type: 'LoadImage', inputs: { image: '{{image}}' } },
    '3': {
      class_type: 'SVD_img2vid_Conditioning',
      inputs: { clip_vision: ['1', 1], init_image: ['2', 0], vae: ['1', 2], width: '{{width}}', height: '{{height}}', video_frames: '{{frames}}', motion_bucket_id: '{{motionBucket}}', fps: '{{fps}}', augmentation_level: 0 },
    },
    '4': { class_type: 'VideoLinearCFGGuidance', inputs: { model: ['1', 0], min_cfg: 1 } },
    '5': {
      class_type: 'KSampler',
      inputs: { model: ['4', 0], seed: '{{seed}}', steps: 20, cfg: 2.5, sampler_name: 'euler', scheduler: 'karras', positive: ['3', 0], negative: ['3', 1], latent_image: ['3', 2], denoise: 1 },
    },
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveAnimatedWEBP', inputs: { images: ['6', 0], filename_prefix: 'AIOMM_video', fps: '{{fps}}', lossless: false, quality: 85, method: 'default' } },
  },
};

/** Default values for the ComfyUI placeholders that are not user settings. */
export const WORKFLOW_VARS: Record<string, Record<string, string | number>> = {
  upscale: { upscaleModel: 'RealESRGAN_x4plus.pth' },
  img2video: { checkpoint: 'svd_xt.safetensors' },
};

/**
 * Cloud models used when the custom "model" field is empty. All of them are
 * replaceable – any model of the provider that takes an image works.
 */
export const DEFAULT_MODELS: Record<string, Record<string, { model: string; imageField: string; extra?: Record<string, unknown> }>> = {
  bgremove: {
    replicate: { model: 'bria/remove-background', imageField: 'image' },
    fal: { model: 'fal-ai/birefnet', imageField: 'image_url' },
  },
  upscale: {
    replicate: { model: 'recraft-ai/recraft-crisp-upscale', imageField: 'image' },
    fal: { model: 'fal-ai/esrgan', imageField: 'image_url' },
  },
  img2video: {
    replicate: { model: 'wan-video/wan-2.2-i2v-fast', imageField: 'image' },
    fal: { model: 'fal-ai/wan-i2v', imageField: 'image_url' },
  },
  editor: {
    openai: { model: 'gpt-image-1', imageField: 'image' },
    replicate: { model: 'black-forest-labs/flux-kontext-pro', imageField: 'input_image' },
    fal: { model: 'fal-ai/flux-kontext/dev', imageField: 'image_url' },
  },
};
