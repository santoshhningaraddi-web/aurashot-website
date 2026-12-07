import axios from 'axios';
import FormData from 'form-data';
import { env } from '../../config/env.js';

const aiHttp = axios.create({
  baseURL: env.aiServiceUrl,
  timeout: 60000,
});

export async function extractFacesFromBuffer(
  buffer,
  filename = 'image.jpg',
  { includeFlipped = false } = {}
) {
  const form = new FormData();
  form.append('image', buffer, { filename, contentType: 'image/jpeg' });

  const response = await aiHttp.post(
    `/api/ai/extract-faces${includeFlipped ? '?includeFlipped=true' : ''}`,
    form,
    {
      headers: {
        ...form.getHeaders(),
        'x-ai-secret': env.aiServiceSecret,
      },
      maxBodyLength: Infinity,
    }
  );
  return response.data;
}

export async function matchFacesAgainstCandidates(
  guestDescriptors,
  candidates,
  threshold = env.aiMatchThreshold
) {
  const queryList = Array.isArray(guestDescriptors?.[0])
    ? guestDescriptors.filter((d) => Array.isArray(d) && d.length > 0)
    : Array.isArray(guestDescriptors) && guestDescriptors.length > 0
      ? [guestDescriptors]
      : [];

  try {
    const response = await aiHttp.post(
      '/api/ai/match',
      {
        descriptors: queryList,
        descriptor: queryList[0] || [],
        candidates,
        threshold,
      },
      {
        headers: { 'x-ai-secret': env.aiServiceSecret },
      }
    );
    return response.data.matches || [];
  } catch {
    // Fallback pure-JS Euclidean distance if AI microservice is temporarily unreachable
    return computeEuclideanMatches(queryList, candidates, threshold);
  }
}

export function computeEuclideanMatches(
  guestDescriptorsInput,
  candidates,
  threshold = env.aiMatchThreshold
) {
  const queryList = Array.isArray(guestDescriptorsInput?.[0])
    ? guestDescriptorsInput.filter((d) => Array.isArray(d) && d.length > 0)
    : Array.isArray(guestDescriptorsInput) && guestDescriptorsInput.length > 0
      ? [guestDescriptorsInput]
      : [];

  if (queryList.length === 0) return [];
  const matches = [];
  for (const photo of candidates) {
    let bestDistance = Infinity;
    for (const face of photo.faces || []) {
      if (!Array.isArray(face.descriptor)) continue;
      for (const qDesc of queryList) {
        if (face.descriptor.length !== qDesc.length) continue;
        let sum = 0;
        for (let i = 0; i < qDesc.length; i += 1) {
          const diff = qDesc[i] - face.descriptor[i];
          sum += diff * diff;
        }
        const dist = Math.sqrt(sum);
        if (dist < bestDistance) bestDistance = dist;
      }
    }
    if (bestDistance <= threshold) {
      const similarity = Math.max(
        1,
        Math.min(100, Math.round((1 - bestDistance / (threshold * 1.45)) * 100))
      );
      matches.push({
        photoId: photo.photoId,
        distance: Number(bestDistance.toFixed(4)),
        similarity,
      });
    }
  }
  matches.sort((a, b) => a.distance - b.distance);
  return matches;
}

export async function checkAiServiceHealth() {
  try {
    const res = await aiHttp.get('/health', { timeout: 3000 });
    return { online: true, ...res.data };
  } catch (err) {
    return { online: false, error: err.message };
  }
}
