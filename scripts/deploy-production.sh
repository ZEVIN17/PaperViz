#!/bin/bash
# ============================================
# PaperViz 生产环境部署脚本
# 用于服务器部署
# ============================================

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# 默认配置
SERVER_HOST=""
SERVER_USER="root"
SERVER_PATH="/var/www/paperviz"
SSH_PORT="22"

# ============================================
# 打印帮助信息
# ============================================
print_help() {
    echo "用法: $0 [选项]"
    echo ""
    echo "选项:"
    echo "  --host <host>      服务器 IP 或域名 (必须)"
    echo "  --user <user>      SSH 用户名 (默认: root)"
    echo "  --port <port>      SSH 端口 (默认: 22)"
    echo "  --path <path>      远程部署路径 (默认: /var/www/paperviz)"
    echo "  --build-only       仅构建 Docker 镜像，不上传"
    echo "  --no-build         跳过构建，仅上传和启动"
    echo "  --help             显示帮助信息"
    echo ""
    echo "示例:"
    echo "  $0 --host 103.251.89.253"
    echo "  $0 --host 103.251.89.253 --user ubuntu"
    echo "  $0 --host 103.251.89.253 --build-only"
}

# ============================================
# 解析命令行参数
# ============================================
parse_args() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --host)
                SERVER_HOST="$2"
                shift 2
                ;;
            --user)
                SERVER_USER="$2"
                shift 2
                ;;
            --port)
                SSH_PORT="$2"
                shift 2
                ;;
            --path)
                SERVER_PATH="$2"
                shift 2
                ;;
            --build-only)
                BUILD_ONLY=true
                shift
                ;;
            --no-build)
                NO_BUILD=true
                shift
                ;;
            --help)
                print_help
                exit 0
                ;;
            *)
                echo -e "${RED}未知参数: $1${NC}"
                print_help
                exit 1
                ;;
        esac
    done

    if [[ -z "$SERVER_HOST" ]]; then
        echo -e "${RED}错误: 必须指定 --host 参数${NC}"
        print_help
        exit 1
    fi
}

# ============================================
# 检查本地环境
# ============================================
check_local_env() {
    echo -e "${GREEN}[1/6] 检查本地环境...${NC}"
    
    # 检查 Docker
    if ! command -v docker &> /dev/null; then
        echo -e "${RED}错误: Docker 未安装${NC}"
        exit 1
    fi
    
    # 检查 Docker Compose
    if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
        echo -e "${RED}错误: Docker Compose 未安装${NC}"
        exit 1
    fi
    
    # 检查 rsync
    if ! command -v rsync &> /dev/null; then
        echo -e "${YELLOW}警告: rsync 未安装，将使用 scp 替代${NC}"
        USE_RSYNC=false
    else
        USE_RSYNC=true
    fi
    
    echo -e "${GREEN}✓ 本地环境检查通过${NC}"
}

# ============================================
# 检查远程服务器环境
# ============================================
check_remote_env() {
    echo -e "${GREEN}[2/6] 检查远程服务器环境...${NC}"
    
    # 测试 SSH 连接
    if ! ssh -p $SSH_PORT -o ConnectTimeout=5 -o StrictHostKeyChecking=no $SERVER_USER@$SERVER_HOST "echo 'SSH 连接成功'" &> /dev/null; then
        echo -e "${RED}错误: 无法连接到服务器 $SERVER_USER@$SERVER_HOST${NC}"
        exit 1
    fi
    
    # 检查服务器 Docker
    if ! ssh -p $SSH_PORT $SERVER_USER@$SERVER_HOST "docker --version" &> /dev/null; then
        echo -e "${RED}错误: 服务器未安装 Docker${NC}"
        exit 1
    fi
    
    # 检查服务器目录
    ssh -p $SSH_PORT $SERVER_USER@$SERVER_HOST "mkdir -p $SERVER_PATH"
    
    echo -e "${GREEN}✓ 远程服务器环境检查通过${NC}"
}

# ============================================
# 构建前端和 Docker 镜像
# ============================================
build_images() {
    echo -e "${GREEN}[3/6] 构建前端和 Docker 镜像...${NC}"
    
    # 构建前端
    echo "构建前端..."
    npm run build
    
    # 构建 Docker 镜像
    echo "构建 Docker 镜像..."
    if docker compose version &> /dev/null; then
        docker compose -f docker-compose.yml -f docker-compose.prod.yml build --no-cache
    else
        docker-compose -f docker-compose.yml -f docker-compose.prod.yml build --no-cache
    fi
    
    # 导出 Docker 镜像为 tar 文件
    echo "导出 Docker 镜像..."
    IMAGES=(
        "paperviz-backend"
        "paperviz-python-service"
        "paperviz-translation-service"
        "paperviz-pdf-service"
    )
    
    for img in "${IMAGES[@]}"; do
        docker save -o /tmp/${img}.tar ${img}:latest 2>/dev/null || true
    done
    
    echo -e "${GREEN}✓ 构建完成${NC}"
}

# ============================================
# 同步代码到服务器
# ============================================
sync_to_server() {
    echo -e "${GREEN}[4/6] 同步代码到服务器...${NC}"
    
    # 同步项目文件（排除构建产物和依赖）
    if [[ "$USE_RSYNC" == true ]]; then
        echo "使用 rsync 同步文件..."
        rsync -avz -e "ssh -p $SSH_PORT" \
            --exclude='.git' \
            --exclude='node_modules' \
            --exclude='dist' \
            --exclude='.next' \
            --exclude='venv' \
            --exclude='__pycache__' \
            --exclude='*.pyc' \
            --exclude='.env' \
            --exclude='*.log' \
            --exclude='.DS_Store' \
            ./ $SERVER_USER@$SERVER_HOST:$SERVER_PATH/
    else
        echo "使用 scp 同步文件..."
        scp -P $SSH_PORT -r ./* $SERVER_USER@$SERVER_HOST:$SERVER_PATH/ 2>/dev/null || true
    fi
    
    # 同步 Docker 镜像
    echo "同步 Docker 镜像..."
    for img in /tmp/paperviz-*.tar; do
        if [[ -f "$img" ]]; then
            basename_img=$(basename $img)
            scp -P $SSH_PORT $img $SERVER_USER@$SERVER_HOST:/tmp/
            ssh -p $SSH_PORT $SERVER_USER@$SERVER_HOST "docker load -i /tmp/$basename_img && rm /tmp/$basename_img"
        fi
    done
    
    echo -e "${GREEN}✓ 同步完成${NC}"
}

# ============================================
# 在服务器上部署
# ============================================
deploy_on_server() {
    echo -e "${GREEN}[5/6] 在服务器上部署...${NC}"
    
    ssh -p $SSH_PORT $SERVER_USER@$SERVER_HOST << 'ENDSSH'
        set -e
        cd SERVER_PATH_PLACEHOLDER
        
        # 复制环境变量文件（如果不存在）
        if [[ ! -f ".env.production" ]]; then
            cp .env.production.example .env.production
            echo "请注意: .env.production 已创建，请务必配置后再启动服务!"
        fi
        
        # 停止旧容器
        echo "停止旧容器..."
        docker compose -f docker-compose.yml -f docker-compose.prod.yml down || true
        
        # 启动新容器
        echo "启动新容器..."
        docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
        
        # 等待服务启动
        echo "等待服务启动..."
        sleep 15
        
        # 检查服务状态
        echo ""
        echo "=== 服务状态 ==="
        docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
        
        echo ""
        echo "部署完成!"
ENDSSH

    # 替换路径占位符
    ssh -p $SSH_PORT $SERVER_USER@$SERVER_HOST "sed -i 's|SERVER_PATH_PLACEHOLDER|$SERVER_PATH|g' ~/.bashrc" 2>/dev/null || true
    
    echo -e "${GREEN}✓ 服务器部署完成${NC}"
}

# ============================================
# 显示部署结果
# ============================================
show_result() {
    echo ""
    echo "=========================================="
    echo -e "${GREEN}🎉 生产环境部署完成!${NC}"
    echo "=========================================="
    echo ""
    echo -e "${BLUE}服务器地址:${NC}"
    echo "  - 前端: http://$SERVER_HOST"
    echo "  - 后端 API: http://$SERVER_HOST:3001"
    echo ""
    echo -e "${YELLOW}后续操作:${NC}"
    echo "  1. SSH 登录服务器: ssh $SERVER_USER@$SERVER_HOST"
    echo "  2. 配置环境变量: cd $SERVER_PATH && nano .env.production"
    echo "  3. 重启服务: cd $SERVER_PATH && docker compose -f docker-compose.yml -f docker-compose.prod.yml restart"
    echo "  4. 查看日志: docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f"
    echo ""
}

# ============================================
# 主函数
# ============================================
main() {
    parse_args "$@"
    
    echo "=========================================="
    echo "  PaperViz 生产环境部署"
    echo "  服务器: $SERVER_HOST"
    echo "  路径: $SERVER_PATH"
    echo "=========================================="
    echo ""
    
    check_local_env
    check_remote_env
    
    if [[ "$NO_BUILD" != true ]]; then
        build_images
    else
        echo -e "${YELLOW}[3/6] 跳过构建步骤${NC}"
    fi
    
    sync_to_server
    deploy_on_server
    
    show_result
}

main "$@"
