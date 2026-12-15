###############################################################################
# PQC discovery demo estate
#
# A small, throwaway set of AWS resources that gives the discovery tool a mix
# of post-quantum-ready and classical-only findings to report. Nothing here
# serves traffic: the tool reads configuration only, so the load balancers have
# no targets and a security group that admits nothing.
#
#   terraform init
#   terraform apply                                   # about $0.03 an hour
#   terraform apply -var enable_network_load_balancer=false   # free, but 0% ready
#   terraform destroy                                 # tear everything down
#
# What counts as ready. The discovery tool counts an in-transit endpoint as
# post-quantum ready only when it offers ML-KEM key exchange AND accepts nothing
# older than TLS 1.3 (lib/readiness.ts), following the ASD ISM Guidelines for
# Cryptography (read 15 December 2026): only the latest version of TLS is used;
# ML-KEM-768 or ML-KEM-1024, preferably 1024; ML-DSA-65 or ML-DSA-87, preferably
# 87; RSA, DH, ECDH and ECDSA not approved beyond 2030; hybrid schemes not
# recommended, but not prohibited.
#
# That rule decides the shape of this estate:
#   - API Gateway has no post-quantum policy that is TLS 1.3 only, so a custom
#     domain can never be ready. The tool counts those domains separately, outside
#     its readiness percentage.
#   - CloudFront needs the TLSv1.3_2025 policy, which needs a publicly trusted
#     certificate for a real domain. This demo has neither.
#   - A load balancer listener on a TLS 1.3-only PQ policy is ready, and so is
#     an SFTP server on a 2025-03 policy.
# So the ready endpoints are listeners on one Network Load Balancer, which is
# on by default. With it on, every combination of the opt-in options keeps at
# least half of the endpoints, and at least half of all assets, ready: see
# `pqc_tally`. With it off, nothing in the free estate can be ready.
#
# Cost (us-east-1 list prices; other regions differ by a few percent)
#   Always on   ACM imports, API Gateway domains, CloudFront     $0 idle
#   On          enable_network_load_balancer   NLB + 1 public IP  ~$0.03/hour
#   Opt-in      enable_classic_load_balancer   Classic + 1 IP     ~$0.03/hour
#               enable_kms_keys                4 keys             $4/month
#               enable_transfer_servers        2 SFTP servers    ~$0.60/hour
# The Network Load Balancer costs about $20 a month if left running. Destroy
# the estate, or apply with enable_network_load_balancer=false, between demos.
#
# The Terraform state holds the private keys of the self-signed demo
# certificates. They protect nothing, but keep the state out of git anyway.
###############################################################################

terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 6.20"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

# --- Inputs -------------------------------------------------------------------

variable "region" {
  description = "Region for the regional demo resources. The tool scans every enabled region."
  type        = string
  default     = "ap-southeast-2"
}

variable "name_prefix" {
  description = "Prefix for resource names."
  type        = string
  default     = "pqc-demo"
}

variable "enable_network_load_balancer" {
  description = "Create the Network Load Balancer whose TLS 1.3-only PQ listeners are the ready endpoints (about $0.03 an hour while on)."
  type        = bool
  default     = true
}

variable "enable_classic_load_balancer" {
  description = "Create the Classic Load Balancer, which has no post-quantum option (about $0.03 an hour while on)."
  type        = bool
  default     = false
}

variable "enable_kms_keys" {
  description = "Create four KMS keys, three of them ready ($1 a month each, deleted after a 7-day wait)."
  type        = bool
  default     = false
}

variable "enable_transfer_servers" {
  description = "Create two SFTP servers (about $0.30 an hour each while on)."
  type        = bool
  default     = false
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project   = "pqc-discovery-demo"
      ManagedBy = "terraform"
    }
  }
}

resource "random_id" "suffix" {
  byte_length = 3
}

locals {
  # Never resolved: API Gateway and ACM only need the names to match each other.
  demo_domain = "${var.name_prefix}-${random_id.suffix.hex}.example.com"
}

# --- Certificates (free) ------------------------------------------------------
# Self-signed and imported, so no domain ownership is needed. ACM has no ML-DSA
# certificates, so every certificate is a classical finding: keep them few.
#   rsa2048   classical, the usual case           quantum-vulnerable
#   rsa1024   breakable today                     quantum-vulnerable + deprecated

locals {
  certificates = {
    rsa2048 = { algorithm = "RSA", rsa_bits = 2048, ecdsa_curve = null }
    rsa1024 = { algorithm = "RSA", rsa_bits = 1024, ecdsa_curve = null }
  }
}

resource "tls_private_key" "demo" {
  for_each = local.certificates

  algorithm   = each.value.algorithm
  rsa_bits    = each.value.rsa_bits
  ecdsa_curve = each.value.ecdsa_curve
}

resource "tls_self_signed_cert" "demo" {
  for_each = local.certificates

  private_key_pem       = tls_private_key.demo[each.key].private_key_pem
  validity_period_hours = 8760
  allowed_uses          = ["digital_signature", "key_encipherment", "server_auth"]
  dns_names             = [local.demo_domain, "*.${local.demo_domain}"]

  subject {
    common_name  = "*.${local.demo_domain}"
    organization = "PQC discovery demo"
  }
}

resource "aws_acm_certificate" "demo" {
  for_each = local.certificates

  private_key      = tls_private_key.demo[each.key].private_key_pem
  certificate_body = tls_self_signed_cert.demo[each.key].cert_pem

  tags = { Name = "${var.name_prefix}-${each.key}" }
}

# --- API Gateway custom domains (free) ----------------------------------------
# A custom domain carries a security policy whether or not an API is mapped.
# No API Gateway policy is both post-quantum and TLS 1.3 only, so neither
# domain can be ready. They show the two ways a domain falls short.
#   pq-fips   hybrid ML-KEM, but TLS 1.2 still accepted      hybrid PQ, not ready
#   legacy    still accepts TLS 1.0               quantum-vulnerable + deprecated

locals {
  api_domains = {
    pq-fips = { policy = "SecurityPolicy_TLS13_1_2_FIPS_PFS_PQ_2025_09", access_mode = "STRICT" }
    legacy  = { policy = "TLS_1_0", access_mode = null }
  }
}

resource "aws_api_gateway_domain_name" "demo" {
  for_each = local.api_domains

  domain_name              = "${each.key}-api.${local.demo_domain}"
  regional_certificate_arn = aws_acm_certificate.demo["rsa2048"].arn
  security_policy          = each.value.policy
  # Enhanced (SecurityPolicy_*) policies must also set an endpoint access mode.
  endpoint_access_mode = each.value.access_mode

  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

# --- CloudFront (free while idle) ---------------------------------------------
# The default *.cloudfront.net certificate pins the policy to TLSv1: CloudFront
# offers hybrid ML-KEM to TLS 1.3 viewers, yet still accepts TLS 1.0. The tool
# should show both halves of that, and neither the tool nor the tally below
# counts it as ready. Raising the floor needs a publicly trusted certificate and a real
# domain, which this demo does not have. Creating takes about 5 minutes,
# deleting about 15.

resource "aws_cloudfront_distribution" "demo" {
  enabled         = true
  comment         = "${var.name_prefix}: default certificate, TLSv1 floor"
  price_class     = "PriceClass_100"
  is_ipv6_enabled = true

  origin {
    origin_id   = "placeholder"
    domain_name = "example.com"

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  default_cache_behavior {
    target_origin_id       = "placeholder"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    # AWS managed policy "CachingDisabled".
    cache_policy_id = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

# --- Load balancers (hourly charge) -------------------------------------------
# Listeners are free; the charge is per load balancer. So one Network Load
# Balancer carries all the ready endpoints, as a balancer fronting several
# services would:
#
#   NLB  443, 8443, 9443     ELBSecurityPolicy-TLS13-1-3-PQ-2025-09        ready
#        10443, 11443, 12443 ELBSecurityPolicy-TLS13-1-3-FIPS-PQ-2025-09   ready
#   CLB  443                 ELBSecurityPolicy-2016-08   no PQ policy exists for Classic
#
# Both policies offer hybrid ML-KEM (X25519MLKEM768, SecP256r1MLKEM768,
# SecP384r1MLKEM1024) and accept TLS 1.3 only. Both balancers are
# internet-facing in scheme, which is what the tool reads to set exposure, but
# the security group has no rules, so nothing can reach them.

locals {
  nlb = var.enable_network_load_balancer
  clb = var.enable_classic_load_balancer
  lb  = local.nlb || local.clb

  nlb_listeners = local.nlb ? {
    "443"   = "ELBSecurityPolicy-TLS13-1-3-PQ-2025-09"
    "8443"  = "ELBSecurityPolicy-TLS13-1-3-PQ-2025-09"
    "9443"  = "ELBSecurityPolicy-TLS13-1-3-PQ-2025-09"
    "10443" = "ELBSecurityPolicy-TLS13-1-3-FIPS-PQ-2025-09"
    "11443" = "ELBSecurityPolicy-TLS13-1-3-FIPS-PQ-2025-09"
    "12443" = "ELBSecurityPolicy-TLS13-1-3-FIPS-PQ-2025-09"
  } : {}
}

data "aws_availability_zones" "available" {
  state = "available"

  filter {
    name   = "opt-in-status"
    values = ["opt-in-not-required"]
  }
}

resource "aws_vpc" "demo" {
  count = local.lb ? 1 : 0

  cidr_block = "10.99.0.0/24"
  tags       = { Name = var.name_prefix }
}

resource "aws_internet_gateway" "demo" {
  count = local.lb ? 1 : 0

  vpc_id = aws_vpc.demo[0].id
  tags   = { Name = var.name_prefix }
}

resource "aws_subnet" "public" {
  count = local.lb ? 1 : 0

  vpc_id            = aws_vpc.demo[0].id
  cidr_block        = cidrsubnet(aws_vpc.demo[0].cidr_block, 2, count.index)
  availability_zone = data.aws_availability_zones.available.names[count.index]
  tags              = { Name = "${var.name_prefix}-public-${count.index + 1}" }
}

resource "aws_route_table" "public" {
  count = local.lb ? 1 : 0

  vpc_id = aws_vpc.demo[0].id
  tags   = { Name = "${var.name_prefix}-public" }

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.demo[0].id
  }
}

resource "aws_route_table_association" "public" {
  count = local.lb ? 1 : 0

  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public[0].id
}

resource "aws_security_group" "closed" {
  count = local.lb ? 1 : 0

  name        = "${var.name_prefix}-closed"
  description = "No rules: the demo load balancers accept no traffic"
  vpc_id      = aws_vpc.demo[0].id
  tags        = { Name = "${var.name_prefix}-closed" }
}

# Network Load Balancer: post-quantum policies. One subnet keeps it to one public IP.
resource "aws_lb" "nlb" {
  count = local.nlb ? 1 : 0

  name               = "${var.name_prefix}-nlb-pq"
  load_balancer_type = "network"
  internal           = false
  subnets            = [aws_subnet.public[0].id]
  security_groups    = [aws_security_group.closed[0].id]

  depends_on = [aws_internet_gateway.demo]
}

resource "aws_lb_target_group" "nlb" {
  for_each = local.nlb_listeners

  name        = "${var.name_prefix}-nlb-${each.key}"
  port        = 443
  protocol    = "TCP"
  target_type = "ip"
  vpc_id      = aws_vpc.demo[0].id
}

resource "aws_lb_listener" "nlb" {
  for_each = local.nlb_listeners

  load_balancer_arn = aws_lb.nlb[0].arn
  port              = tonumber(each.key)
  protocol          = "TLS"
  ssl_policy        = each.value
  certificate_arn   = aws_acm_certificate.demo["rsa2048"].arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.nlb[each.key].arn
  }
}

# Classic Load Balancer: the generation with no post-quantum option.
resource "aws_elb" "classic" {
  count = local.clb ? 1 : 0

  name            = "${var.name_prefix}-classic"
  internal        = false
  subnets         = [aws_subnet.public[0].id]
  security_groups = [aws_security_group.closed[0].id]

  listener {
    lb_port            = 443
    lb_protocol        = "https"
    instance_port      = 80
    instance_protocol  = "http"
    ssl_certificate_id = aws_acm_certificate.demo["rsa2048"].arn
  }

  depends_on = [aws_internet_gateway.demo]
}

resource "aws_load_balancer_policy" "classic_tls" {
  count = local.clb ? 1 : 0

  load_balancer_name = aws_elb.classic[0].name
  policy_name        = "${var.name_prefix}-tls-2016-08"
  policy_type_name   = "SSLNegotiationPolicyType"

  policy_attribute {
    name  = "Reference-Security-Policy"
    value = "ELBSecurityPolicy-2016-08"
  }
}

resource "aws_load_balancer_listener_policy" "classic_tls" {
  count = local.clb ? 1 : 0

  load_balancer_name = aws_elb.classic[0].name
  load_balancer_port = 443
  policy_names       = [aws_load_balancer_policy.classic_tls[0].policy_name]
}

# --- KMS keys (opt-in, $1 a month each) ---------------------------------------
# Not endpoints, but the only place a pure post-quantum algorithm shows up.
# The ML-DSA key uses the parameter set the ISM prefers and keeps approved
# beyond 2030; AES-256 and HMAC-SHA-512 are the symmetric strengths it targets.
# KMS also has ML-KEM keys (ML_KEM_1024), but AWS provider 6.75 does not know
# that key spec yet. Destroy schedules deletion; the keys stop billing at once
# and vanish in 7 days.

locals {
  kms_keys = var.enable_kms_keys ? {
    "ml-dsa-87"    = { spec = "ML_DSA_87", usage = "SIGN_VERIFY", ready = true }             # post-quantum
    "aes-256-gcm"  = { spec = "SYMMETRIC_DEFAULT", usage = "ENCRYPT_DECRYPT", ready = true } # fine as is
    "hmac-sha-512" = { spec = "HMAC_512", usage = "GENERATE_VERIFY_MAC", ready = true }      # fine as is
    "rsa-2048"     = { spec = "RSA_2048", usage = "ENCRYPT_DECRYPT", ready = false }         # quantum-vulnerable
  } : {}
}

resource "aws_kms_key" "demo" {
  for_each = local.kms_keys

  description              = "${var.name_prefix} ${each.key}"
  customer_master_key_spec = each.value.spec
  key_usage                = each.value.usage
  deletion_window_in_days  = 7
}

resource "aws_kms_alias" "demo" {
  for_each = local.kms_keys

  name          = "alias/${var.name_prefix}-${each.key}"
  target_key_id = aws_kms_key.demo[each.key].key_id
}

# --- Transfer Family SFTP servers (opt-in, hourly charge) ---------------------
# No users are created, so nobody can sign in.
#   pq       TransferSecurityPolicy-2025-03   hybrid ML-KEM SSH key exchange
#   legacy   TransferSecurityPolicy-2018-11   classical, with SHA-1 key exchange

locals {
  transfer_servers = var.enable_transfer_servers ? {
    pq     = "TransferSecurityPolicy-2025-03"
    legacy = "TransferSecurityPolicy-2018-11"
  } : {}
}

resource "aws_transfer_server" "demo" {
  for_each = local.transfer_servers

  protocols              = ["SFTP"]
  endpoint_type          = "PUBLIC"
  identity_provider_type = "SERVICE_MANAGED"
  security_policy_name   = each.value

  tags = { Name = "${var.name_prefix}-sftp-${each.key}" }
}

# --- Outputs ------------------------------------------------------------------

output "demo_domain" {
  description = "Placeholder domain the certificates and API Gateway domains hang off."
  value       = local.demo_domain
}

output "expected_findings" {
  description = "What a scan of this account should report, to check against the tool."
  value = {
    acm = { for k, c in aws_acm_certificate.demo : k => c.arn }
    apigateway = {
      for k, d in aws_api_gateway_domain_name.demo : d.domain_name => d.security_policy
    }
    cloudfront = {
      (aws_cloudfront_distribution.demo.domain_name) = "TLSv1 (default certificate)"
    }
    elbv2       = { for port, policy in local.nlb_listeners : "${var.name_prefix}-nlb-pq:${port}" => policy }
    elb_classic = local.clb ? { "${var.name_prefix}-classic:443" = "ELBSecurityPolicy-2016-08" } : {}
    kms         = { for k, v in local.kms_keys : "alias/${var.name_prefix}-${k}" => v.spec }
    transfer    = { for k, s in aws_transfer_server.demo : s.id => s.security_policy_name }
  }
}

# Counts every asset the scan should report and how many are ready by the rule
# in the header. `endpoints` is the figure on the tool's readiness dial, which
# leaves out API Gateway because AWS offers no ready policy for it.
locals {
  tally = {
    acm        = { ready = 0, total = length(local.certificates) }
    apigateway = { ready = 0, total = length(local.api_domains) }
    cloudfront = { ready = 0, total = 1 }
    elb = {
      ready = length([for p in values(local.nlb_listeners) : p if strcontains(p, "-TLS13-1-3-") && strcontains(p, "-PQ-")])
      total = length(local.nlb_listeners) + (local.clb ? 1 : 0)
    }
    kms      = { ready = length([for k in local.kms_keys : k if k.ready]), total = length(local.kms_keys) }
    transfer = { ready = length([for p in values(local.transfer_servers) : p if endswith(p, "-2025-03")]), total = length(local.transfer_servers) }
  }
  tally_ready = sum([for g in values(local.tally) : g.ready])
  tally_total = sum([for g in values(local.tally) : g.total])

  endpoint_groups = ["cloudfront", "elb", "transfer"]
  endpoints_ready = sum([for name in local.endpoint_groups : local.tally[name].ready])
  endpoints_total = sum([for name in local.endpoint_groups : local.tally[name].total])
}

output "pqc_tally" {
  description = "Assets that are post-quantum ready against the ASD ISM, by group and overall."
  value = merge(
    { for name, g in local.tally : name => "${g.ready} of ${g.total}" },
    {
      endpoints = "${local.endpoints_ready} of ${local.endpoints_total} (${floor(local.endpoints_ready * 100 / local.endpoints_total)}%)"
      overall   = "${local.tally_ready} of ${local.tally_total} (${floor(local.tally_ready * 100 / local.tally_total)}%)"
    },
  )
}

output "hourly_cost_estimate_usd" {
  description = "Rough running cost of the opt-in resources, at us-east-1 list prices."
  value = format("%.2f", sum([
    local.nlb ? 0.03 : 0,
    local.clb ? 0.03 : 0,
    var.enable_kms_keys ? 4 / 730 : 0,
    var.enable_transfer_servers ? 0.60 : 0,
  ]))
}
