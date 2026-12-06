# SPDX-License-Identifier: GPL-3.0-or-later
include $(TOPDIR)/rules.mk

PKG_NAME:=smartsafehub-app-image-studio
PKG_VERSION:=1.0.13
PKG_RELEASE:=1
PKG_LICENSE:=GPL-3.0-or-later
PKG_LICENSE_FILES:=source/LICENSE source/LICENSES/GPL-3.0-or-later.txt
PKG_MAINTAINER:=SmartSafeHub Contributors
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/$(PKG_NAME)
  SECTION:=utils
  CATEGORY:=Utilities
  TITLE:=Image Studio
  DEPENDS:=+uhttpd
endef

define Package/$(PKG_NAME)/description
  Local browser image editor using WebAssembly. No server-side image processing.
endef

define Build/Prepare
	$(INSTALL_DIR) $(PKG_BUILD_DIR)/source
	$(CP) ./src ./web ./scripts ./tests ./LICENSES ./.github ./.gitignore ./package.json ./Makefile ./LICENSE ./README.md ./QA.md ./DEVELOPMENT.md ./CHANGELOG.md ./LICENSE-POLICY.md ./THIRD_PARTY_NOTICES.md ./license-policy.json $(PKG_BUILD_DIR)/source/
	$(INSTALL_DIR) $(PKG_BUILD_DIR)/source/frontend
	$(CP) ./frontend/main.tsx ./frontend/package.json ./frontend/package-lock.json ./frontend/tsconfig.json ./frontend/vite.config.mjs $(PKG_BUILD_DIR)/source/frontend/
endef

define Build/Configure
endef

define Build/Compile
	cd $(PKG_BUILD_DIR)/source && node scripts/build.mjs
endef

define Package/$(PKG_NAME)/install
	$(INSTALL_DIR) $(1)/www/image-studio
	$(CP) $(PKG_BUILD_DIR)/source/dist/. $(1)/www/image-studio/
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
