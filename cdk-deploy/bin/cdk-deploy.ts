#!/usr/bin/env node
import { deployReactSpa } from "react-app-cdk-deploy"

deployReactSpa({
  stackName: "VideoDownloaderFrontEndStack",
  domainName: "videos.ruchij.com",
  artifactBucket: "video-downloader-front-end-bundles.ruchij.com",
  // react-app-cdk-deploy v2 names the stack from GITHUB_REF_NAME before the local git branch,
  // so a workflow acting on a branch other than the one it runs for must say which branch.
  branch: process.env.DEPLOY_BRANCH
}).catch((error) => {
  console.error(error)
  process.exit(1)
})
