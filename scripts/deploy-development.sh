#!/bin/bash
# ============================================
# PaperViz 本地开发/测试环境部署脚本
# 用于本地 Docker 测试
# ============================================

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# ============================================
# 打印帮助信息
# ============================================
print_help() {
    echo "用法: $0 [选项]"
    echo ""
    echo "选项:"
    echo "  --env <env>        环境类型: development (默认) 或 production"
    echo "  --build            强制重新构建镜像"
    echo "  --no-build         跳过构建，直接启动"
    echo "  --logs             启动后显示日志"
    echo "  --clean            先清理容器和卷再部署"
    echo "  --help             显示帮助信息"
    echo ""
    echo "示例:"
    echo "  $0                           # 默认启动开发环境"
    echo "  $0 --env production          # 使用生产配置"
    echo "  $0 --build --logs           # 构建并显示日志"
    echo "  $0 --clean                  # 清理后重新部署"
}

# ============================================
# 解析命令行参数
# ============================================
ENV_TYPE="development"
FORCE_BUILD=false
NO_BUILD=false
SHOW_LOGS=false
CLEAN=false

parse_args() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --env)
                ENV_TYPE="$2"
                shift 2
                ;;
            --build)
                FORCE_BUILD=true
                shift
                ;;
            --no-build)
                NO_BUILD=true
                shift
                ;;
            --logs)
                SHOW_LOGS=true
                shift
                ;;
            --clean)
                CLEAN=true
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
}

# ============================================
# 检查环境
# ============================================
check_environment() {
    echo -e "${GREEN}[1/5] 检查环境...${NC}"
    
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
    
    # 检查环境变量文件
    ENV_FILE=".env.${ENV_TYPE}"
    if [[ ! -f "$ENV_FILE" ]]; then
        echo -e "${YELLOW}警告: $ENV_FILE 不存在，尝试使用 .env${NC}"
        if [[ ! -f ".env" ]]; then
            echo -e "${RED}错误: .env 文件也不存在${NC}"
            exit 1
        fi
        ENV_FILE=".env"
    fi
    
    echo -e "${GREEN}✓ 环境检查通过${NC}"
    echo "  使用环境文件: $ENV_FILE"
}

# ============================================
# 清理环境
# ============================================
clean_environment() {
    echo -e "${YELLOW}清理旧容器和卷...${NC}"
    
    if docker compose version &> /dev/null; then
        docker compose -f docker-compose.yml down -v --remove-orphans 2>/dev/null || true
    else
        docker-compose -f docker-compose.yml down -v --remove-orphans 2>/dev/null || true
    fi
    
    echo -e "${GREEN}✓ 清理完成${NC}"
}

# ============================================
# 构建镜像
# ============================================
build_images() {
    if [[ "$NO_BUILD" == true ]]; then
        echo -e "${YELLOW}[2/5] 跳过构建步骤${NC}"
        return
    fi
    
    echo -e "${GREEN}[2/5] 构建 Docker 镜像...${NC}"
    
    # 根据环境选择 docker-compose 文件
    if [[ "$ENV_TYPE" == "production" ]]; then
        DOCKER_COMPOSE_FILES="-f docker-compose.yml -f docker-compose.prod.yml"
    else
        DOCKER_COMPOSE_FILES="-f docker-compose.yml"
    fi
    
    if [[ "$FORCE_BUILD" == true ]]; then
        echo "强制重新构建..."
        if docker compose version &> /dev/null; then
            docker compose $DOCKER_COMPOSE_FILES build --no-cache
        else
            docker-compose $DOCKER_COMPOSE_FILES build --no-cache
        fi
    else
        echo "增量构建..."
        if docker compose version &> /dev/null; then
            docker compose $DOCKER_COMPOSE_FILES build
        else
            docker-compose $DOCKER_COMPOSE_FILES build
        fi
    fi
    
    echo -e "${GREEN}✓ 构建完成${NC}"
}

# ============================================
# 启动服务
# ============================================
start_services() {
    echo -e "${GREEN}[3/5] 启动服务...${NC}"
    
    # 根据环境选择 docker-compose 文件
    if [[ "$ENV_TYPE" == "production" ]]; then
        DOCKER_COMPOSE_FILES="-f docker-compose.yml -f docker-compose.prod.yml"
    else
        DOCKER_COMPOSE_FILES="-f docker-compose.yml"
    fi
    
    # 清理旧容器
    if [[ "$CLEAN" == true ]]; then
        if docker compose version &> /dev/null; then
            docker compose $DOCKER_COMPOSE_FILES down -v --remove-orphans 2>/dev/null || true
        else
            docker-compose $DOCKER_COMPOSE_FILES down -v --remove-orphans 2>/dev/null || true
        fi
    else
        if docker compose version &> /dev/null; then
            docker compose $DOCKER_COMPOSE_FILES down 2>/dev/null || true
        else
            docker-compose $DOCKER_COMPOSE_FILES down 2>/dev/null || true
        fi
    fi
    
    # 启动服务
    echo "启动 Docker 容器..."
    if docker compose version &> /dev/null; then
        docker compose $DOCKER_COMPOSE_FILES up -d
    else
        docker-compose $DOCKER_COMPOSE_FILES up -d
    fi
    
    echo -e "${GREEN}✓ 服务启动完成${NC}"
}

# ============================================
# 等待服务就绪
# ============================================
wait_for_services() {
    echo -e "${GREEN}[4/5] 等待服务就绪...${NC}"
    
    # 根据环境选择 docker-compose 文件
    if [[ "$ENV_TYPE" == "production" ]]; then
        DOCKER_COMPOSE_FILES="-f docker-compose.yml -f docker-compose.prod.yml"
    else
        DOCKER_COMPOSE_FILES="-f docker-compose.yml"
    fi
    
    # 等待服务启动
    echo "等待服务健康检查..."
    sleep 10
    
    # 显示服务状态
    echo ""
    echo "=== 服务状态 ==="
    if docker compose version &> /dev/null; then
        docker compose $DOCKER_COMPOSE_FILES ps
    else
        docker-compose $DOCKER_COMPOSE_FILES ps
    fi
    
    echo -e "${GREEN}✓ 服务就绪${NC}"
}

# ============================================
# 显示结果
# ============================================
show_result() {
    echo ""
    echo "=========================================="
    echo -e "${GREEN}🎉 本地部署完成!${NC}"
    echo "=========================================="
    echo ""
    echo -e "${BLUE}服务地址:${NC}"
    
    if [[ "$ENV_TYPE" == "production" ]]; then
        echo "  - 前端: http://localhost:3000"
        echo "  - 后端 API: http://localhost:3001"
        echo "  - Python 服务: http://localhost:8000"
        echo "  - 翻译服务: http://localhost:8001"
        echo "  - PDF 服务: http://localhost:8002"
    else
        echo "  - 前端 (Vite): http://localhost:3000"
        echo "  - 后端 API: http://localhost:3001"
        echo "  - Python 服务: http://localhost:8000"
        echo "  - 翻译服务: http://localhost:8001"
        echo "  - PDF 服务: http://localhost:8002"
    fi
    
    echo ""
    echo -e "${YELLOW}常用命令:${NC}"
    
    if [[ "$ENV_TYPE" == "production" ]]; then
        echo "  查看日志: docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f"
        echo "  停止服务: docker compose -f docker-compose.yml -f docker-compose.prod.yml down"
        echo "  重启服务: docker compose -f docker-compose.yml -f docker-compose.prod.yml restart"
    else
        echo "  查看日志: docker compose logs -f"
        echo "  停止服务: docker compose down"
        echo "  重启服务: docker compose restart"
    fi
    
    if [[ "$SHOW_LOGS" == true ]]; then
        echo ""
        echo "=== 实时日志 (Ctrl+C 退出) ==="
        if docker compose version &> /dev/null; then
            docker compose $DOCKER_COMPOSE_FILES logs -f
        else
            docker-compose $DOCKER_COMPOSE_FILES logs -f
        fi
    fi
    echo ""
}

# ============================================
# 主函数
# ============================================
main() {
    parse_args "$@"
    
    echo "=========================================="
    echo "  PaperViz 本地部署"
    echo "  环境: $ENV_TYPE"
    echo "=========================================="
    echo ""
    
    check_environment
    
    if [[ "$CLEAN" == true ]]; then
        clean_environment
    fi
    
    build_images
    start_services
    wait_for_services
    show_result
}

main "$@"
